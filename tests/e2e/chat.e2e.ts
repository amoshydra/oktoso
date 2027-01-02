import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import {
  createFakeProviderServer,
  resetFakeProviderState,
  type FakeProviderServer,
} from "@amoshydra/oktoso-testing";

const HUB_PORT = 8799;
const TOKEN = "e2e-token-long-enough";
const BASE_URL = `http://127.0.0.1:${HUB_PORT}`;

let providers: FakeProviderServer[] = [];
let root: string | undefined;
let configPath: string | undefined;
let configBody: string | undefined;
let hub: ChildProcess | undefined;
let browser: Browser | undefined;
let context: BrowserContext | undefined;
let page: Page | undefined;

async function waitForHealth(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${BASE_URL}/api/v1/health`);
      if (response.ok) return;
    } catch {
      // The hub is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The E2E hub did not become healthy");
}

async function startHub(): Promise<void> {
  if (!configPath || !configBody) {
    throw new Error("The E2E hub config is not ready");
  }
  await writeFile(configPath, configBody, { mode: 0o600 });
  hub = spawn(process.execPath, ["dist/hub.js", "--config", configPath], {
    env: {
      ...process.env,
      HUB_TUI: "0",
      HUB_PAIRING_PROMPT: "0",
      LOG_LEVEL: "error",
    },
    stdio: "ignore",
  });
  await waitForHealth();
}

async function stopHub(): Promise<void> {
  const current = hub;
  hub = undefined;
  if (!current || current.exitCode !== null || current.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      current.kill("SIGKILL");
      finish();
    }, 5_000);
    current.once("exit", finish);
    current.kill("SIGTERM");
    if (current.exitCode !== null || current.signalCode !== null) finish();
  });
}

/** Tests share the real hub binary; reset its disk state per test so handoffs
 * and settings from one scenario cannot alter another scenario's transcript. */
async function resetHubState(): Promise<void> {
  await stopHub();
  if (!root) throw new Error("The E2E root is not ready");
  await rm(join(root, "data"), { recursive: true, force: true });
  await startHub();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A short silent WAV so Chromium decodes the blob without an audio device. */
function silentWav(seconds = 0.25): Buffer {
  const sampleRate = 8_000;
  const samples = Math.floor(sampleRate * seconds);
  const data = Buffer.alloc(samples * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

async function startSpeechServer(
  options: {
    delayMs?: number;
    voices?: Array<{ id: string; name?: string; gender?: string }>;
  } = {},
): Promise<{
  server: Server;
  url: string;
  body: () => string;
  firstBody: Promise<string>;
  calls: () => number;
}> {
  let captured = "";
  let calls = 0;
  let resolveFirstBody: ((value: string) => void) | undefined;
  const firstBody = new Promise<string>((resolve) => {
    resolveFirstBody = resolve;
  });
  const wav = silentWav();
  const server = createServer((request, response) => {
    if (
      request.method === "GET" &&
      request.url?.endsWith("/audio/voices")
    ) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          voices: options.voices ?? [
            { id: "af_heart", gender: "female" },
            { id: "am_michael", gender: "male" },
          ],
        }),
      );
      return;
    }
    if (
      request.method !== "POST" ||
      !request.url?.endsWith("/audio/speech")
    ) {
      response.writeHead(404).end();
      return;
    }
    calls += 1;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      captured = Buffer.concat(chunks).toString("utf8");
      if (calls === 1) resolveFirstBody?.(captured);
      const respond = () => {
        response.writeHead(200, { "Content-Type": "audio/wav" });
        response.end(wav);
      };
      if (options.delayMs) setTimeout(respond, options.delayMs);
      else respond();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  return {
    server,
    url: `http://127.0.0.1:${port}/v1`,
    body: () => captured,
    firstBody,
    calls: () => calls,
  };
}

async function openSession(title: string): Promise<void> {
  if (!page) throw new Error("The E2E page is not ready");
  await page
    .getByRole("button", { name: "Sessions", exact: true })
    .click({ timeout: 10_000 });
  // Forks keep their own root row, so match the title exactly instead of
  // letting a newer "... (fork)" row win the prefix match.
  await page
    .getByRole("button", { name: new RegExp(`^${escapeRegExp(title)}(?:,|$)`) })
    .first()
    .click({ timeout: 10_000 });
  await page
    .locator(".chat-composer textarea, .composer-readonly")
    .first()
    .waitFor({ timeout: 10_000 });
}

/** Open the single Inspector if needed and select one of its tabs. */
async function ensureInspector(tab: "details" | "artifacts" = "details"): Promise<void> {
  if (!page) throw new Error("The E2E page is not ready");
  const inspector = page.locator("#session-inspector");
  const toggle = page.getByRole("button", { name: /^Inspector/ });
  await toggle.waitFor({ timeout: 10_000 });
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (await inspector.isVisible().catch(() => false)) break;
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.click();
    }
    await page.waitForTimeout(100);
  }
  await inspector.waitFor({ timeout: 10_000 });
  const tabButton = inspector.getByRole("tab", {
    name: tab === "details" ? "Details" : /^Artifacts/,
  });
  if ((await tabButton.getAttribute("aria-selected")) !== "true") {
    await tabButton.click();
  }
  await page
    .locator(tab === "details" ? "#session-details" : "#session-artifacts")
    .waitFor({ timeout: 10_000 });
}

async function sendPrompt(text: string): Promise<void> {
  if (!page) throw new Error("The E2E page is not ready");
  await page.locator(".chat-composer textarea").fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

async function transcriptText(ref: string): Promise<string> {
  const response = await page!.request.get(
    `${BASE_URL}/api/v1/sessions/${encodeURIComponent(ref)}/messages?limit=50`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  if (!response.ok()) return "";
  const body = (await response.json()) as {
    data: Array<{ parts: Array<{ type: string; text?: string }> }>;
  };
  return body.data
    .flatMap((message) =>
      message.parts
        .filter((part) => part.type === "text")
        .map((part) => part.text ?? ""),
    )
    .join("\n");
}

/** Wait until the hub publishes a user message event for a session. */
async function waitForHubMessageEvent(
  sessionRef: string,
  text: string,
  afterSeq: number,
  timeoutMs = 10_000,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      `${BASE_URL}/api/v1/events?after=${afterSeq}&heartbeat=30000`,
      {
        headers: {
          Accept: "text/event-stream",
          Authorization: `Bearer ${TOKEN}`,
        },
        signal: controller.signal,
      },
    );
    if (!response.ok || !response.body) {
      throw new Error(`Hub event stream failed with HTTP ${response.status}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
        const payload = block
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (!payload) continue;
        const event = JSON.parse(payload) as {
          type?: string;
          sessionRef?: string;
          data?: {
            message?: {
              role?: string;
              sessionRef?: string;
              parts?: Array<{ type?: string; text?: string }>;
            };
          };
        };
        if (event.type !== "message.created") continue;
        const message = event.data?.message;
        if (!message || message.role !== "user") continue;
        if ((event.sessionRef ?? message.sessionRef) !== sessionRef) continue;
        const content = (message.parts ?? [])
          .filter((part) => part.type === "text")
          .map((part) => part.text ?? "")
          .join("\n");
        if (content.includes(text)) return;
      }
    }
    throw new Error("Hub event stream closed before the message arrived");
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function clearSessionHistory(): Promise<void> {
  await page!.request.delete(
    `${BASE_URL}/api/v1/sessions/${encodeURIComponent("desktop-opencode:ses_auth")}/draft`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  if (providers[0]) {
    await fetch(`${providers[0].url}/api/session/ses_auth/revert`, {
      method: "DELETE",
    }).catch(() => undefined);
  }
}

beforeAll(async () => {
  providers = await Promise.all([
    createFakeProviderServer({ kind: "opencode", port: 0 }),
    createFakeProviderServer({ kind: "openwebui", port: 0 }),
    createFakeProviderServer({ kind: "hermes", port: 0 }),
  ]);
  root = await mkdtemp(join(tmpdir(), "oktoso-e2e-"));
  configPath = join(root, "hub.config.json");
  configBody = `${JSON.stringify(
    {
      host: "127.0.0.1",
      port: HUB_PORT,
      token: TOKEN,
      dataDir: join(root, "data"),
      automation: { enabled: true },
      providers: [
        {
          id: "desktop-opencode",
          type: "opencode",
          name: "Desktop OpenCode",
          baseUrl: providers[0]!.url,
          auth: {
            kind: "basic",
            username: "opencode",
            password: "e2e-password",
          },
          enabled: true,
        },
        {
          id: "openwebui",
          type: "openwebui",
          name: "Open WebUI",
          baseUrl: providers[1]!.url,
          auth: { kind: "bearer", token: "e2e-token" },
          enabled: true,
        },
        {
          id: "rpi-hermes",
          type: "hermes",
          name: "Hermes",
          baseUrl: providers[2]!.url,
          auth: { kind: "bearer", token: "e2e-token" },
          enabled: true,
        },
      ],
    },
    null,
    2,
  )}\n`;
  await startHub();
  browser = await chromium.launch({
    headless: true,
    args: ["--host-resolver-rules=MAP oktoso.insecure 127.0.0.1"],
  });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await stopHub();
  await Promise.all(providers.map((provider) => provider.close()));
  if (root) await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  if (!browser) throw new Error("The E2E browser is not ready");
  await resetHubState();
  resetFakeProviderState();
  // The production shell registers a service worker. A worker can serve a
  // request without passing through page.route, which makes route-driven
  // fixtures flaky on slower runners. Keep every test on the network.
  context = await browser.newContext({ serviceWorkers: "block" });
  page = await context.newPage();
  await page.addInitScript((token) => {
    sessionStorage.setItem("oktoso-token", token);
  }, TOKEN);
  await page.goto(BASE_URL);
  await page.getByRole("button", { name: "Sessions" }).waitFor({ timeout: 15_000 });
});

afterEach(async () => {
  await context?.close();
  context = undefined;
  page = undefined;
  if (providers[0]) {
    await fetch(`${providers[0].url}/api/session/ses_auth/revert`, {
      method: "DELETE",
    }).catch(() => undefined);
  }
});

/**
 * Offline-queue and push coverage needs the real worker. The default context
 * blocks it so page.route fixtures stay deterministic.
 */
async function useServiceWorkerPage(): Promise<void> {
  if (!browser) throw new Error("The E2E browser is not ready");
  await context?.close();
  context = await browser.newContext();
  page = await context.newPage();
  await page.addInitScript((token) => {
    sessionStorage.setItem("oktoso-token", token);
  }, TOKEN);
  await page.goto(BASE_URL);
  await page
    .getByRole("button", { name: "Sessions" })
    .waitFor({ timeout: 15_000 });
}

describe("overview shells", () => {
  it("lists running shells and their links across agents", async () => {
    const panel = page!.locator(".overview-shells");
    await panel.waitFor({ timeout: 15_000 });
    await panel
      .locator(".shell-item-command", { hasText: "pnpm dev" })
      .waitFor({ timeout: 15_000 });
    const devItem = panel.locator(".shell-item", { hasText: "pnpm dev" });
    await expect(
      devItem.locator(".shell-item-session").textContent(),
    ).resolves.toContain("Refactor session index");

    const link = panel.locator(".shell-link", { hasText: "localhost:5173" });
    await link.waitFor({ timeout: 15_000 });
    await expect(link.getAttribute("href")).resolves.toBe(
      "http://localhost:5173/",
    );

    for (const width of [1440, 1024, 390, 320]) {
      await page!.setViewportSize({ width, height: 900 });
      await page!.waitForTimeout(120);
      const overflow = await page!.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${width}px document overflow`).toBeLessThanOrEqual(0);
    }
    await page!.setViewportSize({ width: 1280, height: 900 });

    await devItem.locator(".shell-item-session").click();
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
    await expect(page!.locator(".topbar-title").textContent()).resolves.toContain(
      "Refactor session index",
    );
  });
});

describe("session live work", () => {
  it("shows a provider shell that has no transcript shell part", async () => {
    await openSession("Fix auth race in gateway");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await expect(line.textContent()).resolves.toContain("sleep 900");

    await line.click();
    const panel = page!.locator("#live-work-panel");
    await panel.waitFor({ timeout: 10_000 });
    await expect(
      panel.locator(".live-work-command-text").textContent(),
    ).resolves.toBe("sleep 900");
    await expect(
      panel.locator(".live-work-command-copy").textContent(),
    ).resolves.toContain("Copy");

    await panel.getByRole("button", { name: /Next/ }).click();
    await expect(panel.locator(".live-work-kind").textContent()).resolves.toBe(
      "Subagent",
    );
    await expect(
      panel.getByRole("button", { name: "Open chat" }).isVisible(),
    ).resolves.toBe(true);
  });

  it("shows the full command and full output for a live shell", async () => {
    await openSession("Refactor session index");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await expect(line.textContent()).resolves.toContain("pnpm dev");

    await line.click();
    const panel = page!.locator("#live-work-panel");
    await panel.waitFor({ timeout: 10_000 });
    await expect(
      panel.locator(".live-work-command-text").textContent(),
    ).resolves.toBe("pnpm dev");
    await expect(
      panel.locator(".live-work-command-copy").textContent(),
    ).resolves.toContain("Copy");
    await expect(panel.locator(".live-work-output").textContent()).resolves.toContain(
      "VITE",
    );

    await panel.getByRole("button", { name: "Full output" }).click();
    const dialog = page!.getByRole("dialog", { name: "Full output" });
    await dialog.waitFor({ timeout: 10_000 });
    await expect(
      dialog.locator(".live-work-output-full").textContent(),
    ).resolves.toContain("http://localhost:5173/");
    await dialog.getByRole("button", { name: "Close output" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
  });

  it("closes the full-output dialog on Back", async () => {
    await openSession("Refactor session index");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await line.click();
    const panel = page!.locator("#live-work-panel");
    await panel.waitFor({ timeout: 10_000 });
    await panel.getByRole("button", { name: "Full output" }).click();
    const dialog = page!.getByRole("dialog", { name: "Full output" });
    await dialog.waitFor({ timeout: 10_000 });
    const chatUrl = page!.url();

    await page!.goBack();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
    expect(page!.url()).toBe(chatUrl);
    await expect(
      panel.locator(".live-work-command-text").textContent(),
    ).resolves.toBe("pnpm dev");
  });

  it("closes the subagent stop confirmation on Back", async () => {
    await openSession("Fix auth race in gateway");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await line.click();
    const panel = page!.locator("#live-work-panel");
    await panel.waitFor({ timeout: 10_000 });
    await panel.getByRole("button", { name: /Next/ }).click();
    await expect(panel.locator(".live-work-kind").textContent()).resolves.toBe(
      "Subagent",
    );
    await panel.getByRole("button", { name: "Stop", exact: true }).click();
    const stop = page!.getByRole("dialog", { name: "Stop subagent?" });
    await stop.waitFor({ timeout: 10_000 });
    const chatUrl = page!.url();

    await page!.goBack();
    await stop.waitFor({ state: "hidden", timeout: 5_000 });
    expect(page!.url()).toBe(chatUrl);
    await expect(panel.locator(".live-work-kind").textContent()).resolves.toBe(
      "Subagent",
    );
  });

  it("fits the full-output dialog and tails new output", async () => {
    await openSession("Refactor session index");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await line.click();
    const panel = page!.locator("#live-work-panel");

    const base = `${Array.from(
      { length: 120 },
      (_, index) => `demo line ${String(index + 1).padStart(3, "0")}`,
    ).join("\n")}\n`;
    let appended = "";
    await page!.route(
      /\/api\/v1\/shells\/[^/]+\/output(?:\?.*)?$/,
      async (route) => {
        const text = base + appended;
        const url = new URL(route.request().url());
        const cursor = Number(url.searchParams.get("cursor") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 65_536);
        const output = text.slice(cursor, cursor + limit);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            output,
            cursor: cursor + output.length,
            size: text.length,
            truncated: false,
          }),
        });
      },
    );

    await page!.setViewportSize({ width: 390, height: 844 });
    await panel.getByRole("button", { name: "Full output" }).click();
    const dialog = page!.getByRole("dialog", { name: "Full output" });
    await dialog.waitFor({ timeout: 10_000 });

    for (const width of [390, 320]) {
      await page!.setViewportSize({ width, height: 844 });
      await page!.waitForTimeout(100);
      await expect(
        dialog
          .locator("h2")
          .evaluate((element) => element.getBoundingClientRect().height),
      ).resolves.toBeLessThan(30);

      const geometry = await dialog.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const button = element
          .querySelector(".live-work-dialog-foot .btn")!
          .getBoundingClientRect();
        const body = element.querySelector(
          ".live-work-output-dialog-body",
        ) as HTMLElement;
        return {
          dialogRight: rect.right,
          dialogBottom: rect.bottom,
          buttonRight: button.right,
          buttonBottom: button.bottom,
          overflow:
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
          bodyScrollable: body.scrollHeight > body.clientHeight,
        };
      });
      expect(geometry.buttonRight).toBeLessThanOrEqual(
        geometry.dialogRight + 0.5,
      );
      expect(geometry.buttonBottom).toBeLessThanOrEqual(
        geometry.dialogBottom + 0.5,
      );
      expect(geometry.overflow).toBeLessThanOrEqual(0);
      expect(geometry.bodyScrollable).toBe(true);
    }

    appended = "live tail after open\n";
    await expect
      .poll(
        async () =>
          (await dialog.locator(".live-work-output-full").textContent()) ?? "",
        { timeout: 15_000 },
      )
      .toContain("live tail after open");

    await dialog.getByRole("button", { name: "Close output" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
    await page!.setViewportSize({ width: 1280, height: 720 });
  });

  it("keeps a shell with many long links usable", async () => {
    const sessionRef = "desktop-opencode:ses_rust";
    const urls = Array.from(
      { length: 100 },
      (_, index) =>
        `http://localhost:${8000 + index}/a/very/long/path/that/must/wrap/without/clipping/at/narrow/widths`,
    );
    await page!.route(/\/api\/v1\/shells(?:\?.*)?$/, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "desktop-opencode:sh_many_links",
              nativeID: "sh_many_links",
              providerID: "desktop-opencode",
              sessionRef,
              command:
                "node server.js --host 0.0.0.0 --port 8080 --config ./config/very-long-development-config-name.json",
              status: "running",
              startedAt: Date.now() - 240_000,
              urls,
              ports: urls.map((url) => Number(new URL(url).port)),
            },
          ],
        }),
      });
    });

    await openSession("Port hub to Rust");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await line.click();
    const panel = page!.locator("#live-work-panel");
    const more = panel.getByRole("button", {
      name: "Show all 100 links",
    });
    await more.waitFor({ timeout: 10_000 });
    await more.click();

    const dialog = page!.getByRole("dialog", { name: "Links" });
    await dialog.waitFor({ timeout: 10_000 });
    await expect(
      dialog.locator(".live-work-link-row").count(),
    ).resolves.toBe(100);
    await expect(
      dialog.locator(".live-work-link-row").last().textContent(),
    ).resolves.toContain("8099");

    for (const width of [1440, 1024, 390, 320]) {
      await page!.setViewportSize({ width, height: 900 });
      await page!.waitForTimeout(120);
      const overflow = await page!.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${width}px document overflow`).toBeLessThanOrEqual(0);
      const rowOverflow = await dialog
        .locator(".live-work-link-row")
        .last()
        .evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(rowOverflow, `${width}px long link overflow`).toBeLessThanOrEqual(
        0,
      );
    }

    await page!.goBack();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
    expect(page!.url()).toContain("/sessions/");

    // Closing with the control removes the same history entry.
    await more.click();
    await dialog.waitFor({ timeout: 10_000 });
    await dialog.getByRole("button", { name: "Close links" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
    await page!.waitForTimeout(100);
    await page!.goBack();
    await page!.getByRole("button", { name: "New session" }).waitFor({
      timeout: 10_000,
    });
    await page!.setViewportSize({ width: 1280, height: 720 });
  });

  it("stops a live shell from the panel", async () => {
    await openSession("Refactor session index");
    const line = page!.locator(".live-work-line");
    await line.waitFor({ timeout: 15_000 });
    await expect(line.textContent()).resolves.toContain("pnpm dev");
    await line.click();
    const panel = page!.locator("#live-work-panel");
    await panel.getByRole("button", { name: "Stop" }).click();

    // The transcript still has a running shell part for this command, so the
    // provider list and the fallback must both drop the stopped shell.
    await expect.poll(() => line.count(), { timeout: 15_000 }).toBe(0);
  });
});

describe("chat sending", () => {
  it("renders the user message before the send request completes", async () => {
    await openSession("Fix auth race in gateway");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page!.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await gate;
      await route.continue();
    });

    const text = `Optimistic ${Date.now()}`;
    await sendPrompt(text);

    await page!
      .locator(".chat-message.user", { hasText: text })
      .waitFor({ state: "visible", timeout: 1_000 });
    await page!.locator(".message-send-state", { hasText: "Sending…" }).waitFor({
      state: "visible",
      timeout: 1_000,
    });

    release();
    await page!.waitForTimeout(1_200);
    expect(
      await page!.locator(".chat-message.user", { hasText: text }).count(),
    ).toBe(1);
  });

  it("marks a failed send and retries with the same idempotency key", async () => {
    await openSession("Fix auth race in gateway");
    let failNext = true;
    const keys: string[] = [];
    await page!.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      if (failNext) {
        failNext = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "internal",
              message: "E2E forced send failure",
              retryable: true,
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    const text = `Retry ${Date.now()}`;
    await sendPrompt(text);
    const failed = page!.locator(".message-send-state.error", {
      hasText: "Not sent.",
    });
    await failed.waitFor({ state: "visible", timeout: 3_000 });
    await failed.getByRole("button", { name: "Retry" }).click();
    await page!
      .locator(".message-send-state", { hasText: "Sending…" })
      .waitFor({ state: "visible", timeout: 2_000 });
    await failed.waitFor({ state: "hidden", timeout: 3_000 });

    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    await page!.waitForTimeout(1_200);
    expect(
      await page!.locator(".chat-message.user", { hasText: text }).count(),
    ).toBe(1);
  });

  it("sends from an insecure origin without crypto.randomUUID", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await page.goto(`http://oktoso.insecure:${HUB_PORT}`);
    await page
      .getByRole("button", { name: "Sessions" })
      .waitFor({ timeout: 15_000 });

    expect(
      await page.evaluate(() => ({
        secure: window.isSecureContext,
        randomUUID: typeof crypto.randomUUID,
      })),
    ).toEqual({ secure: false, randomUUID: "undefined" });

    await openSession("Fix auth race in gateway");
    const text = `Insecure origin ${Date.now()}`;
    await sendPrompt(text);
    await page
      .locator(".chat-message.user", { hasText: text })
      .waitFor({ timeout: 15_000 });
  });

  it("surfaces a failure that happens before the optimistic message", async () => {
    await openSession("Fix auth race in gateway");
    await page!.evaluate(() => {
      Object.defineProperty(Crypto.prototype, "randomUUID", {
        configurable: true,
        value: () => {
          throw new Error("forced id failure");
        },
      });
    });

    await sendPrompt("Forced preflight failure");
    await page!
      .locator(".alert", { hasText: "forced id failure" })
      .waitFor({ state: "visible", timeout: 2_000 });
    expect(
      await page!
        .locator(".chat-message.user", { hasText: "Forced preflight failure" })
        .count(),
    ).toBe(0);
  });

  it("restores the draft when a send fails", async () => {
    await openSession("Fix auth race in gateway");
    await page!.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "internal",
            message: "E2E forced send failure",
            retryable: true,
          },
        }),
      });
    });

    const text = `Draft ${Date.now()}`;
    const saved = page!.waitForResponse(
      (response) =>
        response.url().includes("/draft") &&
        response.request().method() === "PUT",
      { timeout: 15_000 },
    );
    await sendPrompt(text);
    await page!
      .locator(".message-send-state.error", { hasText: "Not sent." })
      .waitFor({ state: "visible", timeout: 3_000 });
    await saved;

    await page!.reload();
    await page!.locator(".chat-composer textarea").waitFor();
    await page!.waitForFunction(
      (expected) =>
        (
          document.querySelector(
            ".chat-composer textarea",
          ) as HTMLTextAreaElement | null
        )?.value === expected,
      text,
      { timeout: 15_000 },
    );
  });

  it("queues a running follow-up and promotes or returns it", async () => {
    await openSession("Refactor session index");
    await sendPrompt(`Slow queue check ${Date.now()}`);

    const queueAction = page!.getByRole("button", {
      name: "Queue message for the running agent",
    });
    await queueAction.waitFor({ state: "visible", timeout: 15_000 });

    const text = `Queued ${Date.now()}`;
    await page!.locator(".chat-composer textarea").fill(text);
    await queueAction.click();

    const tray = page!.locator(".composer-queued");
    await tray.waitFor({ state: "visible", timeout: 15_000 });
    expect(await tray.textContent()).toContain(text);
    expect(await page!.locator(".composer-queued-list").count()).toBe(0);
    expect(
      await page!.locator(".chat-message.user", { hasText: text }).count(),
    ).toBe(0);

    if (!page) throw new Error("The E2E page is not ready");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page!.locator(".composer-queued-summary").click();
    await page!.locator(".composer-queued-list").waitFor({ timeout: 15_000 });
    await tray.getByRole("button", { name: "Send now" }).click();
    await tray.waitFor({ state: "hidden", timeout: 15_000 });
    const promoted = page!.locator(".chat-message.user", { hasText: text }).last();
    await promoted.waitFor({ state: "visible", timeout: 15_000 });
    await expect
      .poll(() => promoted.locator(".message-send-state").innerText())
      .toContain("Steer pending.");

    const existingDraft = `Draft before queue restore ${Date.now()}`;
    const second = `Queued again ${Date.now()}`;
    await page!.locator(".chat-composer textarea").fill(second);
    await queueAction.click();
    await tray.waitFor({ state: "visible", timeout: 15_000 });
    await page!.locator(".chat-composer textarea").fill(existingDraft);
    await page!.locator(".composer-queued-summary").click();
    await tray
      .getByRole("button", { name: "Return queued message to composer" })
      .click();
    await tray.waitFor({ state: "hidden", timeout: 15_000 });
    // The cross returns the queued text to the composer, replacing any draft,
    // and the browser undo restores the replaced draft in one step.
    expect(
      await page!.locator(".chat-composer textarea").inputValue(),
    ).toBe(second);
    await page!.keyboard.press("Control+z");
    await expect
      .poll(() => page!.locator(".chat-composer textarea").inputValue())
      .toBe(existingDraft);
    expect(
      await page!.locator(".chat-message.user", { hasText: second }).count(),
    ).toBe(0);
  });

  it("shows a steered message as pending until OpenCode delivers it", async () => {
    await openSession("Fix auth race in gateway");
    await sendPrompt(`Slow steer seed ${Date.now()}`);

    const steerButton = page!.getByRole("button", {
      name: "Steer the running agent",
    });
    await steerButton.waitFor({ state: "visible", timeout: 15_000 });

    const text = `Pending steer ${Date.now()}`;
    await page!.locator(".chat-composer textarea").fill(text);
    await steerButton.click();

    const row = page!.locator(".chat-message.user", { hasText: text }).last();
    await row.waitFor({ state: "visible", timeout: 15_000 });
    await expect
      .poll(() => row.locator(".message-send-state").innerText())
      .toContain("Steer pending.");
    expect(await page!.locator(".composer-queued").count()).toBe(0);

    // Reload drops the local optimistic row; the provider inbox keeps the
    // pending steer visible with the same status.
    await page!.reload();
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    const reloaded = page!.locator(".chat-message.user", { hasText: text }).last();
    await reloaded.waitFor({ state: "visible", timeout: 10_000 });
    await expect
      .poll(() => reloaded.locator(".message-send-state").innerText())
      .toContain("Steer pending.");
  });

  it("opens the mobile model sheet and keeps actions in the tools menu", async () => {
    await openSession("Fix auth race in gateway");
    await page!.setViewportSize({ width: 390, height: 844 });

    const chip = page!.getByRole("button", { name: /Model and agent/ });
    await chip.waitFor({ state: "visible", timeout: 15_000 });
    // The agent alone fits the chip on a phone; the model stays in the sheet.
    expect(
      await chip.evaluate((element) => {
        const model = element.querySelector(".composer-context-model");
        return model ? getComputedStyle(model).display : "missing";
      }),
    ).toBe("none");

    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();
    const menu = page!.locator(".composer-tools-menu");
    await menu
      .getByRole("button", { name: "Suggest a reply" })
      .waitFor({ state: "visible", timeout: 15_000 });
    await menu
      .getByRole("button", { name: "Attach a file" })
      .waitFor({ state: "visible", timeout: 15_000 });
    await chip.click();

    const sheet = page!.getByRole("dialog", { name: "Model & agent" });
    await sheet.waitFor({ state: "visible", timeout: 3_000 });
    await sheet.getByRole("combobox", { name: "Agent" }).waitFor();

    await page!.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden", timeout: 3_000 });
    expect(
      await page!.evaluate(() =>
        document.activeElement?.classList.contains("composer-context-chip"),
      ),
    ).toBe(true);
  });

  it("stacks the session scope under the summary on a narrow screen", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await page!.getByRole("button", { name: "Sessions" }).click();
    const panel = page!.locator(".sessions-panel");
    await panel.locator(".session-scope").waitFor();
    const geometry = await panel.evaluate((element) => {
      const summary = element.querySelector(".panel-head p")!;
      const scope = element.querySelector(".session-scope")!;
      return {
        summaryBottom: summary.getBoundingClientRect().bottom,
        scopeTop: scope.getBoundingClientRect().top,
        chipTops: Array.from(scope.querySelectorAll(".chip")).map((chip) =>
          Math.round(chip.getBoundingClientRect().top),
        ),
      };
    });
    expect(geometry.scopeTop).toBeGreaterThanOrEqual(geometry.summaryBottom);
    expect(new Set(geometry.chipTops).size).toBe(1);
  });

  it("keeps the running mobile composer controls at 44px without overlap", async () => {
    await openSession("Port hub to Rust");
    await page!.setViewportSize({ width: 390, height: 844 });
    await page!.locator(".chat-composer textarea").fill(`Slow cluster ${Date.now()}`);
    await page!.getByRole("button", { name: "Send message" }).click();
    await page!
      .getByRole("button", { name: "Interrupt the running agent" })
      .waitFor({ timeout: 15_000 });

    const rects = await page!.evaluate(() => {
      const selectors = {
        more: ".composer-tools-toggle",
        stop: ".composer-interrupt",
        send: ".composer-send",
      };
      const result: Record<string, { x: number; w: number; h: number; right: number } | null> = {};
      for (const [key, selector] of Object.entries(selectors)) {
        const node = document.querySelector(selector);
        if (!node) {
          result[key] = null;
          continue;
        }
        const rect = node.getBoundingClientRect();
        result[key] = {
          x: Math.round(rect.x),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          right: Math.round(rect.right),
        };
      }
      return result;
    });

    for (const key of ["more", "stop"] as const) {
      expect(rects[key]).not.toBeNull();
      expect(rects[key]!.w).toBe(44);
      expect(rects[key]!.h).toBe(44);
    }
    // Send is a thumb-sized text target, not a 44px icon square.
    expect(rects.send).not.toBeNull();
    expect(rects.send!.w).toBeGreaterThanOrEqual(88);
    expect(rects.send!.h).toBe(44);
    expect(rects.more!.right).toBeLessThanOrEqual(rects.stop!.x);
    expect(rects.stop!.right).toBeLessThanOrEqual(rects.send!.x);

    const glyphs = await page!.evaluate(() => {
      const more = document.querySelector(".composer-tools-toggle");
      const send = document.querySelector(".composer-send");
      return {
        moreText: more?.textContent?.trim() ?? "",
        moreIcon: Boolean(more?.querySelector("svg")),
        sendText: send?.textContent?.trim() ?? "",
        sendIcon: Boolean(send?.querySelector("svg")),
        sendFontSize: send ? getComputedStyle(send).fontSize : "",
        themeVisible: Boolean(
          document.querySelector(".app-shell.chat-open .topbar-theme")
            ? getComputedStyle(
                document.querySelector(".app-shell.chat-open .topbar-theme")!,
              ).display !== "none"
            : false,
        ),
      };
    });
    expect(glyphs.moreText).toBe("");
    expect(glyphs.moreIcon).toBe(true);
    expect(glyphs.sendText).toBe("Steer");
    expect(glyphs.sendIcon).toBe(false);
    expect(glyphs.sendFontSize).toBe("12px");
    expect(glyphs.themeVisible).toBe(false);
  });

  it("keeps the topbar as the only page title", async () => {
    await openSession("Fix auth race in gateway");
    expect(await page!.locator("h1").count()).toBe(1);
    expect(await page!.locator(".chat-doc-title").count()).toBe(0);
    expect(
      await page!.locator(".topbar-title").textContent(),
    ).toContain("Fix auth race in gateway");
  });

  it("floats the jump and keeps the composer fixed while the transcript fades", async () => {
    await openSession("Refactor session index");
    await page!.locator(".live-work-line").waitFor({ timeout: 15_000 });
    const composerTop = await page!
      .locator(".chat-composer-wrap")
      .evaluate((element) => Math.round(element.getBoundingClientRect().top));

    await page!.locator(".chat-panel").evaluate((element) => {
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
    });
    await page!.waitForTimeout(400);

    const middle = await page!.evaluate(() => {
      const panel = document.querySelector(".chat-panel")!;
      const jump = document.querySelector(".chat-jump-float")!;
      const row = document.querySelector(".live-work-line");
      const style = getComputedStyle(panel);
      return {
        classes: panel.className,
        jumpOpacity: getComputedStyle(jump).opacity,
        jumpHidden: jump.getAttribute("aria-hidden"),
        jumpAria: jump.getAttribute("aria-label"),
        jumpText: jump.textContent?.trim() ?? "",
        measure: getComputedStyle(document.querySelector(".chat-message")!).maxWidth,
        fadeTop: style.getPropertyValue("--fade-top").trim(),
        fadeBottom: style.getPropertyValue("--fade-bottom").trim(),
        masked: style.maskImage !== "none",
        composerTop: Math.round(
          document
            .querySelector(".chat-composer-wrap")!
            .getBoundingClientRect().top,
        ),
        rowInPanel: row ? panel.contains(row) : false,
        rowText: row?.textContent?.trim() ?? "",
      };
    });

    expect(middle.classes).toContain("has-above");
    expect(middle.classes).toContain("has-below");
    expect(middle.jumpOpacity).toBe("1");
    expect(middle.jumpAria).toBeNull();
    expect(middle.jumpText.length).toBeGreaterThan(0);
    expect(middle.measure).toBe("640px");
    expect(middle.fadeTop).toBe("24px");
    expect(middle.fadeBottom).toBe("24px");
    expect(middle.masked).toBe(true);
    expect(middle.composerTop).toBe(composerTop);
    expect(middle.rowInPanel).toBe(false);
    expect(middle.rowText).toContain("pnpm dev");

    await page!.locator(".chat-jump-float").click();
    // Simulate streaming content growing during the smooth scroll. The jump
    // must re-pin after it settles, not stop at the old bottom.
    await page!.locator(".chat-panel").evaluate((element) => {
      const spacer = document.createElement("div");
      spacer.style.height = "600px";
      element.append(spacer);
    });
    await page!.waitForFunction(
      () => {
        const panel = document.querySelector(".chat-panel")!;
        const jump = document.querySelector(".chat-jump-float")!;
        return (
          panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 2 &&
          getComputedStyle(jump).opacity === "0"
        );
      },
      undefined,
      { timeout: 15_000 },
    );

    const bottom = await page!.evaluate(() => {
      const panel = document.querySelector(".chat-panel")!;
      const jump = document.querySelector(".chat-jump-float")!;
      const style = getComputedStyle(panel);
      return {
        classes: panel.className,
        jumpHidden: jump.getAttribute("aria-hidden"),
        fadeBottom: style.getPropertyValue("--fade-bottom").trim(),
        composerTop: Math.round(
          document
            .querySelector(".chat-composer-wrap")!
            .getBoundingClientRect().top,
        ),
      };
    });

    expect(bottom.classes).toContain("has-above");
    expect(bottom.classes).not.toContain("has-below");
    expect(bottom.fadeBottom).toBe("0px");
    expect(bottom.jumpHidden).toBe("true");
    expect(bottom.composerTop).toBe(composerTop);
    expect(await page!.locator(".chat-jump-float").getAttribute("data-visible")).toBe(
      "false",
    );
  });

  it("edits an Open WebUI message as an in-chat user branch", async () => {
    await openSession("Fake Open WebUI branches");
    const original = page!.locator(".chat-message.user", {
      hasText: "Continue alternative two.",
    });
    await original.waitFor({ timeout: 10_000 });
    await original.getByRole("button", { name: "Edit message" }).click();
    const editor = page!.locator(".message-edit textarea");
    await editor.waitFor();
    expect(await page!.locator(".message-edit-note").innerText()).toContain(
      "regenerates the answer",
    );
    await editor.fill("Continue the revised branch.");
    await page!.getByRole("button", { name: "Save & resend" }).click();

    const edited = page!.locator(".chat-message.user", {
      hasText: "Continue the revised branch.",
    });
    await edited.waitFor({ timeout: 10_000 });
    await page!
      .getByText("Fake Open WebUI reply: Continue the revised branch.")
      .waitFor({ timeout: 10_000 });
    expect(
      await page!.locator(".topbar-title").innerText(),
    ).toBe("Fake Open WebUI branches");
    expect(
      await page!.locator(".chat-message.user", {
        hasText: "Continue alternative two.",
      }).count(),
    ).toBe(0);

    const picker = edited.locator(".message-branch");
    await picker.waitFor();
    expect(await picker.getAttribute("aria-label")).toBe("Message 2 of 2");
    await picker.getByRole("button", { name: "Previous message" }).click();
    await page!
      .locator(".chat-message.user", { hasText: "Continue alternative two." })
      .waitFor({ timeout: 10_000 });
    await page!
      .getByText("Answer two.")
      .waitFor({ timeout: 10_000 });
  });

  it("edits the first Open WebUI message as a root branch", async () => {
    await openSession("Fake Open WebUI chat");
    const original = page!.locator(".chat-message.user").first();
    await original.waitFor({ timeout: 10_000 });
    expect(await original.innerText()).toContain("Hello from Fake Open WebUI chat");
    await original.getByRole("button", { name: "Edit message" }).click();
    const editor = page!.locator(".message-edit textarea");
    await editor.waitFor();
    await editor.fill("Edited root message.");
    await page!.getByRole("button", { name: "Save & resend" }).click();

    const edited = page!.locator(".chat-message.user", {
      hasText: "Edited root message.",
    });
    await edited.waitFor({ timeout: 10_000 });
    await page!
      .getByText("Fake Open WebUI reply: Edited root message.")
      .waitFor({ timeout: 10_000 });
    const picker = edited.locator(".message-branch");
    await picker.waitFor();
    expect(await picker.getAttribute("aria-label")).toBe("Message 2 of 2");
    await picker.getByRole("button", { name: "Previous message" }).click();
    await page!
      .locator(".chat-message.user", { hasText: "Hello from Fake Open WebUI chat" })
      .waitFor({ timeout: 10_000 });
  });

  it("streams an Open WebUI reply before the send settles", async () => {
    await openSession("Fake Open WebUI chat");
    await page!.locator(".chat-composer textarea").fill("Stream delay");
    await page!.getByRole("button", { name: "Send message" }).click();
    await page!
      .locator(".chat-message.assistant .streaming-label")
      .waitFor({ state: "visible", timeout: 15_000 });
    await page!
      .getByText("Fake Open WebUI reply: Stream delay")
      .waitFor({ timeout: 10_000 });
    await expect
      .poll(
        () =>
          page!
            .locator(".chat-message.assistant .streaming-label")
            .count(),
        { timeout: 15_000 },
      )
      .toBe(0);
  });

  it("shows Open WebUI folders and sends an attachment", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await page.getByRole("button", { name: "Sessions" }).click();
    const folder = page
      .locator(".session-folder-group")
      .filter({ hasText: "Fake Open WebUI chat" })
      .first();
    await folder.waitFor({ timeout: 15_000 });
    expect(await folder.locator(".session-folder-path").first().textContent())
      .toContain("Research");
    const row = folder
      .locator(".session-list-item")
      .filter({ hasText: "Fake Open WebUI chat" })
      .first();
    await row.click();
    await page.locator(".chat-composer textarea").waitFor();

    await page.locator('input[type="file"]').setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("E2E attachment"),
    });
    await page.getByText("notes.txt").first().waitFor({ timeout: 15_000 });
    await page.locator(".chat-composer textarea").fill("Attachment E2E");
    await page!.getByRole("button", { name: "Send message" }).click();

    const message = page.locator(".chat-message.user", {
      hasText: "Attachment E2E",
    });
    await message.waitFor({ timeout: 15_000 });
    expect(await message.textContent()).toContain("notes.txt");
  });

  it("previews and tracks an image upload and bounds its transcript preview", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await openSession("Fix auth race in gateway");
    await page.setViewportSize({ width: 390, height: 844 });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markHeld: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      markHeld = resolve;
    });
    const attachmentRoute = "**/api/v1/attachments*";
    await page.route(attachmentRoute, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      markHeld();
      await gate;
      await route.continue();
    });
    try {
      await page.locator('input[type="file"]').setInputFiles({
        name: "tall-shot.png",
        mimeType: "image/png",
        buffer: solidPng(240, 600),
      });
      await held;
      const tile = page
        .locator(".composer-attachments .composer-attachment")
        .first();
      await tile.waitFor({ timeout: 15_000 });
      expect(
        await tile.locator(".composer-attachment-name").textContent(),
      ).toBe("tall-shot.png");
      const pending = await tile.evaluate((element) => {
        const image = element.querySelector(
          ".composer-attachment-preview img",
        ) as HTMLImageElement | null;
        const progress = element.querySelector('[role="progressbar"]');
        return {
          preview: Boolean(image),
          previewSource: image?.getAttribute("src") ?? "",
          previewLoaded: Boolean(image?.complete && image.naturalWidth > 0),
          progressMax: progress?.getAttribute("aria-valuemax") ?? "",
        };
      });
      expect(pending.preview).toBe(true);
      expect(pending.previewSource).toMatch(/^blob:/);
      expect(pending.previewLoaded).toBe(true);
      expect(pending.progressMax).toBe("100");

      release();
      await page
        .getByRole("button", { name: "Remove tall-shot.png" })
        .waitFor({ timeout: 15_000 });
      const staging = await page.evaluate(() => {
        const tile = document.querySelector(".composer-attachment")!;
        const preview = tile.querySelector(".composer-attachment-preview")!;
        const remove = tile.querySelector(".composer-attachment-remove")!;
        const composer = document.querySelector(".chat-composer")!;
        const tileRect = tile.getBoundingClientRect();
        const previewRect = preview.getBoundingClientRect();
        const removeRect = remove.getBoundingClientRect();
        const composerRect = composer.getBoundingClientRect();
        return {
          previewWidth: Math.round(previewRect.width),
          previewHeight: Math.round(previewRect.height),
          removeWidth: Math.round(removeRect.width),
          removeHeight: Math.round(removeRect.height),
          rightOverflow: Math.round(tileRect.right - composerRect.right),
          documentOverflow:
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        };
      });
      expect(staging.previewWidth).toBe(40);
      expect(staging.previewHeight).toBe(40);
      expect(staging.removeWidth).toBe(44);
      expect(staging.removeHeight).toBe(44);
      expect(staging.rightOverflow).toBeLessThanOrEqual(1);
      expect(staging.documentOverflow).toBe(0);

      const text = `Image attachment E2E ${Date.now()}`;
      await page.locator(".chat-composer textarea").fill(text);
      await page.getByRole("button", { name: "Send message" }).click();
      const message = page
        .locator(".chat-message.user", { hasText: text })
        .last();
      await message.waitFor({ timeout: 15_000 });
      const image = message.locator(".message-attachment img").last();
      await image.waitFor({ timeout: 15_000 });
      await expect
        .poll(
          () =>
            image.evaluate((element) => {
              const img = element as HTMLImageElement;
              return img.complete && img.naturalWidth > 0;
            }),
          { timeout: 15_000 },
        )
        .toBe(true);
      const rendered = await image.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          maxHeight: style.maxHeight,
        };
      });
      expect(rendered.maxHeight).toBe("180px");
      expect(rendered.height).toBeGreaterThan(150);
      expect(rendered.height).toBeLessThanOrEqual(181);
      expect(rendered.width).toBeLessThanOrEqual(81);
    } finally {
      release();
      await page.unroute(attachmentRoute);
    }
  });

  it("keeps a failed attachment in place and retries it", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await openSession("Fix auth race in gateway");
    let attempts = 0;
    const attachmentRoute = "**/api/v1/attachments*";
    await page.route(attachmentRoute, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      attempts += 1;
      if (attempts === 1) {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });
    try {
      await page.locator('input[type="file"]').setInputFiles({
        name: "retry.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("retry attachment"),
      });
      const tile = page
        .locator(".composer-attachments .composer-attachment")
        .first();
      await tile.waitFor({ timeout: 15_000 });
      const retry = tile.getByRole("button", { name: "Retry", exact: true });
      await retry.waitFor({ timeout: 15_000 });
      expect(await tile.getAttribute("class")).toContain("is-failed");
      expect(await tile.textContent()).toContain("Unable to reach the hub");

      await retry.click();
      await page
        .getByRole("button", { name: "Remove retry.txt" })
        .waitFor({ timeout: 15_000 });
      expect(attempts).toBe(2);
      await page.getByRole("button", { name: "Remove retry.txt" }).click();
      await tile.waitFor({ state: "detached", timeout: 5_000 });
    } finally {
      await page.unroute(attachmentRoute);
    }
  });

  it("edits a user message by forking and prefilling the new draft", async () => {
    await openSession("Fix auth race in gateway");
    const original = page!.locator(".chat-message.user", {
      hasText: "Continue with the failing test.",
    });
    await original
      .getByRole("button", { name: "Edit message and fork the session" })
      .click();
    const editor = page!.locator('textarea[aria-label="Edit message"]');
    await editor.waitFor();
    await editor.fill("Edited prompt from E2E");
    await page!.getByRole("button", { name: "Save & fork" }).click();

    await page!.waitForFunction(
      () =>
        (document.querySelector(".chat-composer textarea") as HTMLTextAreaElement | null)
          ?.value === "Edited prompt from E2E",
      undefined,
      { timeout: 15_000 },
    );
    // The draft arrives before the fork's session header; the topbar shows
    // "Session" until it resolves.
    await page!.waitForFunction(
      () =>
        document
          .querySelector(".topbar-title")
          ?.textContent?.toLowerCase()
          .includes("fork") === true,
      undefined,
      { timeout: 10_000 },
    );
    expect(await page!.locator(".topbar-title").textContent()).toContain("fork");
  });

  it("streams a file-part video through a preview ticket", async () => {
    await openSession("Fix auth race in gateway");
    const video = page!.locator("video.message-attachment-video").last();
    await video.waitFor({ timeout: 15_000 });
    const src = await video.getAttribute("src");
    // A session path becomes a ticket URL, not an authenticated blob.
    expect(src).toMatch(/^\/preview\/[0-9a-f-]+\/race\.mp4$/);

    const ranged = await page!.request.get(`${BASE_URL}${src}`, {
      headers: { Range: "bytes=0-3" },
    });
    expect(ranged.status()).toBe(206);
    expect(ranged.headers()["content-range"]).toMatch(/^bytes 0-3\/\d+$/);
    expect((await ranged.body()).byteLength).toBe(4);
  });
});

describe("chat dates", () => {
  it("shows the calendar date on message timestamps and day separators", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_date_visible",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [{ type: "text", text: "Date visibility check" }],
      });
      await route.fulfill({ response, json: body });
    });
    try {
      await openSession("Fix auth race in gateway");
      const row = page!
        .locator(".chat-message", { hasText: "Date visibility check" })
        .last();
      await row.waitFor({ timeout: 15_000 });
      const expected = await page!.evaluate((at) => ({
        message: new Date(at).toLocaleString([], {
          dateStyle: "medium",
          timeStyle: "short",
        }),
        day: new Date(at).toLocaleDateString([], {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
      }), now);
      await expect(
        row.locator(".chat-message-role time").innerText(),
      ).resolves.toBe(expected.message);
      await expect
        .poll(async () => {
          const labels = await page!
            .locator(".chat-date-separator time")
            .allTextContents();
          return labels.includes(`Today · ${expected.day}`);
        })
        .toBe(true);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("chat undo and redo", () => {
  it("undoes the latest turn, shows changed files, and restores it", async () => {
    await clearSessionHistory();
    await openSession("Fix auth race in gateway");
    const prompt = page!.locator(".chat-composer textarea");
    // A previous failed-send test may still be saving its restored draft.
    await prompt.fill("");
    await page!.waitForTimeout(700);
    const latest = page!.locator(".chat-message.user").last();
    await latest.waitFor({ state: "visible", timeout: 15_000 });
    const undoneText = (
      await latest.locator(".chat-message-parts").innerText()
    ).trim();
    expect(undoneText.length).toBeGreaterThan(0);
    const userMessage = page!.locator(".chat-message.user", {
      hasText: undoneText,
    });

    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();
    await page!.getByRole("button", { name: "Undo last turn" }).click();
    const banner = page!.locator(".composer-history");
    await banner.waitFor({ state: "visible", timeout: 15_000 });
    expect(await banner.textContent()).toContain("Undo staged");
    expect(await banner.textContent()).toContain("1 file changed, not restored");
    expect(await prompt.inputValue()).toBe(undoneText);
    await userMessage.waitFor({ state: "hidden", timeout: 15_000 });
    expect(await banner.getByRole("button", { name: "Show prompt" }).count()).toBe(0);
    const redoBoxBefore = await banner
      .getByRole("button", { name: "Redo" })
      .boundingBox();
    await prompt.fill(`${undoneText} edited`);
    await banner.getByRole("button", { name: "Show prompt" }).waitFor({ timeout: 15_000 });
    const redoBoxAfter = await banner
      .getByRole("button", { name: "Redo" })
      .boundingBox();
    // Redo is pinned right: the extra action must grow leftwards.
    expect(Math.abs((redoBoxAfter?.x ?? 0) - (redoBoxBefore?.x ?? 0))).toBeLessThanOrEqual(1);
    await prompt.fill(undoneText);
    await expect
      .poll(() => banner.getByRole("button", { name: "Show prompt" }).count(), {
        timeout: 15_000,
      })
      .toBe(0);

    await banner.getByRole("button", { name: "Show files" }).click();
    expect(await banner.textContent()).toContain("src/auth.ts");
    expect(await banner.textContent()).toContain("modified");

    await banner.getByRole("button", { name: "Restore files" }).click();
    const confirm = banner.locator(".composer-history-confirm");
    await confirm.waitFor({ state: "visible", timeout: 15_000 });
    expect(await confirm.textContent()).toContain(
      "Current edits to these paths may be overwritten.",
    );
    await page!.keyboard.press("Escape");
    await confirm.waitFor({ state: "hidden", timeout: 15_000 });
    await expect
      .poll(
        () =>
          page!.evaluate(() =>
            document.activeElement?.textContent?.trim() ?? "",
          ),
        { timeout: 15_000 },
      )
      .toBe("Restore files");
    await banner.getByRole("button", { name: "Restore files" }).click();
    await confirm.waitFor({ state: "visible", timeout: 15_000 });
    await confirm.getByRole("button", { name: "Restore files" }).click();
    await confirm.waitFor({ state: "hidden", timeout: 15_000 });
    expect(await banner.textContent()).toContain("1 file restored");
    expect(await banner.getByRole("button", { name: "Restore files" }).count()).toBe(0);

    await banner.getByRole("button", { name: "Redo" }).click();
    await banner.waitFor({ state: "hidden", timeout: 15_000 });
    await userMessage.waitFor({ state: "visible", timeout: 15_000 });
    expect(await prompt.inputValue()).toBe("");
  });

  it("moves undo into the composer menu on mobile", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await clearSessionHistory();
    await openSession("Fix auth race in gateway");
    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();
    await page!.getByRole("button", { name: "Undo last turn" }).click();
    const banner = page!.locator(".composer-history");
    await banner.waitFor({ state: "visible", timeout: 15_000 });
    const redoBefore = await banner
      .getByRole("button", { name: "Redo" })
      .boundingBox();
    const promptField = page!.locator(".chat-composer textarea");
    await promptField.fill("keep this draft");
    await banner.getByRole("button", { name: "Show prompt" }).waitFor({ timeout: 15_000 });
    const redoAfter = await banner
      .getByRole("button", { name: "Redo" })
      .boundingBox();
    expect(Math.abs((redoAfter?.x ?? 0) - (redoBefore?.x ?? 0))).toBeLessThanOrEqual(1);
    await promptField.fill("");
    const heights = await banner
      .locator(".composer-history-action")
      .evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().height),
      );
    expect(heights.length).toBeGreaterThan(0);
    expect(heights.every((height) => height >= 44)).toBe(true);
    const overflow = await page!.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await banner.getByRole("button", { name: "Redo" }).click();
  });

  it("undoes and redoes more than one turn on mobile", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await clearSessionHistory();
    await openSession("Fix auth race in gateway");
    const prompt = page!.locator(".chat-composer textarea");
    await prompt.fill("");
    await page!.waitForTimeout(700);

    // Two fresh turns, so the test owns the boundaries it steps across.
    const stamp = Date.now();
    const firstText = `Multi undo A ${stamp}`;
    const secondText = `Multi undo B ${stamp}`;
    for (const text of [firstText, secondText]) {
      await prompt.fill(text);
      await page!.getByRole("button", { name: "Send message" }).click();
      await page!
        .locator(".chat-message.assistant", { hasText: "Fake reply" })
        .last()
        .waitFor({ state: "visible", timeout: 10_000 });
      await prompt.fill("");
      await page!.waitForTimeout(300);
    }

    const banner = page!.locator(".composer-history");
    const undoVia = async (name: RegExp) => {
      await page!
        .getByRole("button", { name: "More composer actions" })
        .click();
      await page!.getByRole("button", { name }).click();
    };

    await undoVia(/^Undo last turn$/);
    await banner.waitFor({ state: "visible", timeout: 15_000 });
    await page!
      .locator(".chat-message.user", { hasText: secondText })
      .waitFor({ state: "hidden", timeout: 15_000 });

    await prompt.fill("");
    await undoVia(/^Undo one more turn$/);
    await page!
      .locator(".chat-message.user", { hasText: firstText })
      .waitFor({ state: "hidden", timeout: 15_000 });

    // Redo walks the boundary forward one turn at a time.
    await banner.getByRole("button", { name: "Redo" }).click();
    await page!
      .locator(".chat-message.user", { hasText: firstText })
      .waitFor({ state: "visible", timeout: 15_000 });
    await page!
      .locator(".chat-message.user", { hasText: secondText })
      .waitFor({ state: "hidden", timeout: 15_000 });

    await banner.getByRole("button", { name: "Redo" }).click();
    await banner.waitFor({ state: "hidden", timeout: 15_000 });
    await page!
      .locator(".chat-message.user", { hasText: secondText })
      .waitFor({ state: "visible", timeout: 15_000 });
  });

  it("explains why Undo is disabled in the mobile composer menu", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    const sessionRoute = /\/api\/v1\/sessions\/[^/]+$/;
    await page!.route(sessionRoute, async (handler) => {
      const response = await handler.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      body.status = "running";
      await handler.fulfill({ response, json: body });
    });
    try {
      await openSession("Fix auth race in gateway");
      await page!
        .getByRole("button", { name: "Interrupt the running agent" })
        .waitFor({ timeout: 10_000 });
      await page!
        .getByRole("button", { name: "More composer actions" })
        .click();
      const undo = page!
        .locator(".composer-tools-menu")
        .getByRole("button", { name: "Undo last turn" });
      expect(await undo.isDisabled()).toBe(true);
      await expect
        .poll(() => page!.locator(".composer-tools-note").innerText(), {
          timeout: 15_000,
        })
        .toContain("Undo waits for the current run");
    } finally {
      await page!.unroute(sessionRoute);
    }
  });

  it("sending while staged accepts the undo", async () => {
    await clearSessionHistory();
    await openSession("Fix auth race in gateway");
    const prompt = page!.locator(".chat-composer textarea");
    await prompt.fill("");
    await page!.waitForTimeout(700);
    const latest = page!.locator(".chat-message.user").last();
    await latest.waitFor({ state: "visible", timeout: 15_000 });
    const undoneText = (
      await latest.locator(".chat-message-parts").innerText()
    ).trim();
    expect(undoneText.length).toBeGreaterThan(0);

    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();
    await page!.getByRole("button", { name: "Undo last turn" }).click();
    const banner = page!.locator(".composer-history");
    await banner.waitFor({ state: "visible", timeout: 15_000 });

    const text = `After undo ${Date.now()}`;
    await sendPrompt(text);
    await banner.waitFor({ state: "hidden", timeout: 10_000 });
    await page!
      .locator(".chat-message.user", { hasText: text })
      .waitFor({ state: "visible", timeout: 15_000 });
    await page!
      .locator(".chat-message.user", { hasText: undoneText })
      .waitFor({ state: "hidden", timeout: 15_000 });
  });
});

const ARTIFACT_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const kind = Buffer.from(type, "ascii");
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([kind, data])), 0);
  return Buffer.concat([length, kind, data, checksum]);
}

function solidPng(width: number, height: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const row = Buffer.alloc(1 + width * 4);
  for (let x = 0; x < width; x += 1) {
    const offset = 1 + x * 4;
    row[offset] = 53;
    row[offset + 1] = 80;
    row[offset + 2] = 200;
    row[offset + 3] = 255;
  }
  const raw = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y += 1) {
    row.copy(raw, y * row.length);
  }
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function installArtifactFixture(now: number): Promise<RegExp> {
  const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
  await page!.route(messagesRoute, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = (await response.json()) as { data: unknown[] };
    body.data.unshift({
      id: "msg_e2e_artifacts",
      sessionRef: "desktop-opencode:ses_auth",
      role: "assistant",
      createdAt: now,
      completedAt: now,
      parts: [
        {
          type: "tool",
          id: "call_e2e_artifact_image",
          name: "read",
          status: "completed",
          input: { path: "assets/hero.png" },
          output: [
            { type: "text", text: "Image read successfully" },
            {
              type: "file",
              name: "assets/hero.png",
              mimeType: "image/png",
              url: ARTIFACT_PNG,
            },
          ],
          startedAt: now - 2_000,
          completedAt: now - 1_000,
        },
        {
          type: "tool",
          id: "call_e2e_artifact_image_alt",
          name: "read",
          status: "completed",
          input: { path: "assets/alt.png" },
          output: [
            { type: "text", text: "Image read successfully" },
            {
              type: "file",
              name: "assets/alt.png",
              mimeType: "image/png",
              url: ARTIFACT_PNG,
            },
          ],
          startedAt: now - 4_000,
          completedAt: now - 3_500,
        },
        {
          type: "tool",
          id: "call_e2e_artifact_read",
          name: "read",
          status: "completed",
          input: { path: "docs/brief.md" },
          output: [{ type: "text", text: "line one\nline two\nline three" }],
          startedAt: now - 800,
          completedAt: now - 500,
        },
      ],
    });
    await route.fulfill({ response, json: body });
  });
  return messagesRoute;
}

async function installLargeArtifactFixture(
  now: number,
  counts: { images: number; files: number },
): Promise<RegExp> {
  const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
  await page!.route(messagesRoute, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = (await response.json()) as { data: unknown[] };
    const parts: unknown[] = [];
    for (let index = 0; index < counts.images; index += 1) {
      const number = String(index + 1).padStart(3, "0");
      const at = now - index * 10;
      parts.push({
        type: "tool",
        id: `call_e2e_many_image_${number}`,
        name: "read",
        status: "completed",
        input: { path: `assets/frame-${number}.png` },
        output: [
          { type: "text", text: "Image read successfully" },
          {
            type: "file",
            name: `assets/frame-${number}.png`,
            mimeType: "image/png",
            url: ARTIFACT_PNG,
          },
        ],
        startedAt: at - 1,
        completedAt: at,
      });
    }
    for (let index = 0; index < counts.files; index += 1) {
      const number = String(index + 1).padStart(3, "0");
      const at = now - index * 10 - 100_000;
      parts.push({
        type: "tool",
        id: `call_e2e_many_file_${number}`,
        name: "read",
        status: "completed",
        input: { path: `docs/note-${number}.md` },
        output: [{ type: "text", text: `line one\nline ${number}` }],
        startedAt: at - 1,
        completedAt: at,
      });
    }
    body.data.unshift({
      id: "msg_e2e_large_artifacts",
      sessionRef: "desktop-opencode:ses_auth",
      role: "assistant",
      createdAt: now,
      completedAt: now,
      parts,
    });
    await route.fulfill({ response, json: body });
  });
  return messagesRoute;
}

describe("session artifacts", () => {
  it("opens the sidebar, previews images and files, and locates the activity step", async () => {
    const messagesRoute = await installArtifactFixture(Date.now());

    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const inspectorToggle = page!.getByRole("button", { name: /^Inspector/ });
      await inspectorToggle.waitFor({ timeout: 10_000 });
      const inspector = page!.locator("#session-inspector");
      await inspector.waitFor({ timeout: 10_000 });
      await expect(inspectorToggle.getAttribute("aria-expanded")).resolves.toBe(
        "true",
      );
      const detailsTab = inspector.getByRole("tab", { name: "Details" });
      const artifactsTab = inspector.getByRole("tab", { name: /^Artifacts/ });
      await expect(detailsTab.getAttribute("aria-selected")).resolves.toBe(
        "true",
      );

      await artifactsTab.click();
      await expect(artifactsTab.getAttribute("aria-selected")).resolves.toBe(
        "true",
      );
      await expect(detailsTab.getAttribute("aria-selected")).resolves.toBe(
        "false",
      );
      await expect(inspectorToggle.getAttribute("aria-expanded")).resolves.toBe(
        "true",
      );
      await expect(
        inspector.locator(".session-inspector-sub").innerText(),
      ).resolves.toBe("Images and files from agent activity");
      const panel = page!.locator("#session-artifacts");
      await panel.waitFor({ timeout: 10_000 });
      await panel.locator(".artifact-thumb").first().waitFor({ timeout: 10_000 });
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(2);
      expect(await panel.locator(".artifact-file").count()).toBe(3);

      await panel.locator(".artifact-thumb").first().click();
      const viewer = page!.locator(".media-viewer");
      await viewer.waitFor({ timeout: 10_000 });
      // The viewer is a native modal dialog: background content is inert.
      await expect(
        viewer.evaluate(
          (node) =>
            node instanceof HTMLDialogElement &&
            node.open &&
            node.matches(":modal"),
        ),
      ).resolves.toBe(true);
      await page!.evaluate(() =>
        document.querySelector<HTMLElement>(".topbar-title")?.focus(),
      );
      await expect
        .poll(() =>
          page!.evaluate(() =>
            Boolean(document.activeElement?.closest(".media-viewer")),
          ),
        )
        .toBe(true);
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "hero.png",
      );
      await expect(
        viewer.locator(".media-viewer-artifact-count").innerText(),
      ).resolves.toBe("1 of 2");
      await viewer.getByRole("button", { name: "Next image" }).click();
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "alt.png",
      );
      await expect(
        viewer.locator(".media-viewer-artifact-count").innerText(),
      ).resolves.toBe("2 of 2");
      await viewer.getByRole("button", { name: "Previous image" }).click();
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "hero.png",
      );
      await viewer.getByRole("button", { name: "Show in chat" }).click();
      await viewer.waitFor({ state: "detached", timeout: 5_000 });
      const located = page!.locator('.activity-tile[data-located="true"]');
      await located.waitFor({ state: "visible", timeout: 5_000 });
      await expect(located.getAttribute("aria-label")).resolves.toContain("Read");
      await expect(panel.isVisible()).resolves.toBe(true);

      await panel
        .locator(".artifact-file")
        .filter({ hasText: "auth.ts" })
        .click();
      const preview = page!.locator(".artifact-preview-sheet");
      await preview.waitFor({ timeout: 10_000 });
      await expect(
        preview.evaluate(
          (node) =>
            node instanceof HTMLDialogElement &&
            node.open &&
            node.matches(":modal"),
        ),
      ).resolves.toBe(true);
      await page!.evaluate(() =>
        document.querySelector<HTMLElement>(".topbar-title")?.focus(),
      );
      await expect
        .poll(() =>
          page!.evaluate(() =>
            Boolean(document.activeElement?.closest(".artifact-preview-sheet")),
          ),
        )
        .toBe(true);
      await expect(
        preview.locator(".artifact-preview-title-row").innerText(),
      ).resolves.toContain("Edited");
      await expect(
        preview.locator(".activity-diff-line.add").innerText(),
      ).resolves.toContain("rotateOnce");
      await page!.goBack();
      await preview.waitFor({ state: "detached", timeout: 5_000 });
      expect(page!.url()).toContain("/sessions/");

      // A native dialog's backdrop is part of the dialog; clicking outside
      // the sheet closes it without reaching the panel behind it.
      await panel
        .locator(".artifact-file")
        .filter({ hasText: "plan.md" })
        .click();
      const backdropPreview = page!.locator(".artifact-preview-sheet");
      await backdropPreview.waitFor({ timeout: 10_000 });
      await page!.mouse.click(10, 10);
      await backdropPreview.waitFor({ state: "detached", timeout: 5_000 });
      await expect(panel.isVisible()).resolves.toBe(true);

      const search = panel.locator(".artifact-search-input");
      await search.fill("hero");
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(1);
      await expect(panel.locator(".artifact-file").count()).resolves.toBe(0);
      await search.fill("");
      await panel.getByRole("button", { name: /^Files/ }).click();
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(0);
      await expect(panel.locator(".artifact-file").count()).resolves.toBe(3);

      await page!.setViewportSize({ width: 390, height: 844 });
      const drawer = page!.locator("#session-inspector");
      await drawer.waitFor({ timeout: 10_000 });
      await expect
        .poll(() => drawer.getAttribute("role"), { timeout: 5_000 })
        .toBe("dialog");
      expect(
        await page!.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);

      await drawer.getByRole("button", { name: /^All/ }).click();
      await drawer
        .locator(".artifact-file")
        .filter({ hasText: "auth.ts" })
        .click();
      const mobilePreview = page!.locator(".artifact-preview-sheet");
      await mobilePreview.waitFor({ timeout: 10_000 });
      await mobilePreview
        .getByRole("button", { name: "Show in chat" })
        .click();
      await page!.locator("#session-inspector").waitFor({
        state: "detached",
        timeout: 5_000,
      });
      await page!
        .locator('.activity-tile[data-located="true"]')
        .waitFor({ state: "visible", timeout: 5_000 });
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("closes the viewer, snapshot sheet, and overlay Inspector one layer per Back", async () => {
    const messagesRoute = await installArtifactFixture(Date.now());
    try {
      await page!.setViewportSize({ width: 390, height: 844 });
      await openSession("Fix auth race in gateway");
      await page!.getByRole("button", { name: /^Inspector/ }).click();
      const inspector = page!.locator("#session-inspector");
      await inspector.waitFor({ timeout: 10_000 });
      await expect
        .poll(() =>
          inspector.evaluate(
            (node) =>
              node instanceof HTMLDialogElement && node.matches(":modal"),
          ),
        )
        .toBe(true);
      await inspector.getByRole("tab", { name: /^Artifacts/ }).click();
      const panel = page!.locator("#session-artifacts");
      const thumb = panel.locator(".artifact-thumb").first();
      await thumb.waitFor({ timeout: 10_000 });
      const inspectedChat = page!.url();
      expect(inspectedChat).toContain("inspector=artifacts");

      await thumb.click();
      const viewer = page!.locator(".media-viewer");
      await viewer.waitFor({ timeout: 10_000 });
      await page!.goBack();
      await viewer.waitFor({ state: "detached", timeout: 5_000 });
      expect(page!.url()).toBe(inspectedChat);
      await inspector.waitFor({ timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            Boolean(document.activeElement?.classList.contains("artifact-thumb")),
          ),
        )
        .toBe(true);

      await panel.locator(".artifact-file").filter({ hasText: "auth.ts" }).click();
      const sheet = page!.locator(".artifact-preview-sheet");
      await sheet.waitFor({ timeout: 10_000 });
      await page!.goBack();
      await sheet.waitFor({ state: "detached", timeout: 5_000 });
      expect(page!.url()).toBe(inspectedChat);
      await inspector.waitFor({ timeout: 5_000 });

      await page!.goBack();
      await inspector.waitFor({ state: "hidden", timeout: 5_000 });
      expect(page!.url()).not.toContain("inspector");
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 5_000 });
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("pages large artifact sets at the bottom and defers offscreen thumbnails", async () => {
    const messagesRoute = await installLargeArtifactFixture(Date.now(), {
      images: 100,
      files: 60,
    });
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const inspector = page!.locator("#session-inspector");
      await inspector.waitFor({ timeout: 10_000 });
      await inspector.getByRole("tab", { name: /^Artifacts/ }).click();
      const panel = page!.locator("#session-artifacts");
      await panel.waitFor({ timeout: 10_000 });
      await panel.locator(".artifact-thumb").first().waitFor({ timeout: 10_000 });

      // The All tab keeps its compact preview.
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(6);
      await panel.getByRole("button", { name: "View all 100" }).click();
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(48);
      await expect(panel.locator('[role="status"]').innerText()).resolves.toBe(
        "Showing 48 of 100 images.",
      );

      // Show more sits after the grid, not in the section header.
      await expect(
        panel.locator(".artifact-grid + .artifact-section-more .artifact-show-more").count(),
      ).resolves.toBe(1);
      const showMore = panel.getByRole("button", {
        name: "Show 48 more images",
      });
      await expect(showMore.count()).resolves.toBe(1);

      // Only thumbnails near the viewport receive their image bytes.
      await expect
        .poll(() => panel.locator(".artifact-thumb img").count())
        .toBeGreaterThan(0);
      const lastThumb = panel.locator(".artifact-thumb").last();
      await expect(lastThumb.locator("img").count()).resolves.toBe(0);
      await expect(lastThumb.getAttribute("aria-busy")).resolves.toBe("true");
      await expect(
        lastThumb.locator(".artifact-thumb-skeleton").count(),
      ).resolves.toBe(1);

      await panel
        .locator(".session-artifacts-body")
        .evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
      await expect.poll(() => lastThumb.locator("img").count()).toBe(1);
      await expect
        .poll(() => lastThumb.getAttribute("aria-busy"))
        .toBeNull();

      await showMore.click();
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(96);
      await expect(panel.locator('[role="status"]').innerText()).resolves.toBe(
        "Showing 96 of 100 images.",
      );
      await panel.getByRole("button", { name: "Show 4 more images" }).click();
      await expect(panel.locator(".artifact-thumb").count()).resolves.toBe(100);
      await expect(panel.locator('[role="status"]').innerText()).resolves.toBe(
        "Showing 100 of 100 images.",
      );
      await expect(panel.locator(".artifact-show-more").count()).resolves.toBe(0);

      // Files use the same bottom batch control.
      await panel
        .locator(".artifact-chip")
        .filter({ hasText: "Files" })
        .click();
      await expect(panel.locator(".artifact-file").count()).resolves.toBe(50);
      await expect(panel.locator('[role="status"]').innerText()).resolves.toBe(
        "Showing 50 of 62 files.",
      );
      await panel.getByRole("button", { name: "Show 12 more files" }).click();
      await expect(panel.locator(".artifact-file").count()).resolves.toBe(62);
      await expect(panel.locator('[role="status"]').innerText()).resolves.toBe(
        "Showing 62 of 62 files.",
      );
      await expect(panel.locator(".artifact-show-more").count()).resolves.toBe(0);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("drives artifacts entirely from the keyboard", async () => {
    const messagesRoute = await installArtifactFixture(Date.now());
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const inspectorToggle = page!.getByRole("button", { name: /^Inspector/ });
      await inspectorToggle.waitFor({ timeout: 10_000 });
      const inspector = page!.locator("#session-inspector");
      await inspector.waitFor({ timeout: 10_000 });

      // Escape closes the desktop Inspector and returns focus to its toggle.
      await inspectorToggle.focus();
      await page!.keyboard.press("Enter");
      await inspector.waitFor({ state: "hidden", timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.classList.contains("topbar-inspector"),
          ),
        )
        .toBe(true);
      await page!.keyboard.press("Enter");
      await inspector.waitFor({ timeout: 10_000 });

      // Arrow keys move across the Inspector tabs; Artifacts opens in place.
      const detailsTab = inspector.getByRole("tab", { name: "Details" });
      await detailsTab.focus();
      await page!.keyboard.press("ArrowRight");
      const artifactsTab = inspector.getByRole("tab", { name: /^Artifacts/ });
      await expect
        .poll(() => artifactsTab.getAttribute("aria-selected"))
        .toBe("true");
      const panel = page!.locator("#session-artifacts");
      await panel.waitFor({ timeout: 10_000 });

      // Escape while Artifacts is active closes and remembers that tab.
      await page!.keyboard.press("Escape");
      await inspector.waitFor({ state: "hidden", timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.classList.contains("topbar-inspector"),
          ),
        )
        .toBe(true);
      await page!.keyboard.press("Enter");
      await inspector.waitFor({ timeout: 10_000 });
      await artifactsTab.focus();
      if ((await artifactsTab.getAttribute("aria-selected")) !== "true") {
        await page!.keyboard.press("Enter");
      }
      await expect
        .poll(() => artifactsTab.getAttribute("aria-selected"))
        .toBe("true");
      await panel.waitFor({ timeout: 10_000 });

      // Filter chips are toggle buttons with pressed state.
      const imagesChip = panel.locator(".artifact-chip").filter({ hasText: "Images" });
      await imagesChip.focus();
      await page!.keyboard.press("Enter");
      await expect
        .poll(() => imagesChip.getAttribute("aria-pressed"))
        .toBe("true");

      // The search field clears on Escape without closing the sidebar.
      const search = panel.locator(".artifact-search-input");
      await search.focus();
      await page!.keyboard.type("hero");
      await expect(search.inputValue()).resolves.toBe("hero");
      await page!.keyboard.press("Escape");
      await expect(search.inputValue()).resolves.toBe("");
      await expect(panel.isVisible()).resolves.toBe(true);

      // Thumbnails open the shared viewer; its focused close button is the
      // first tab stop and its pager and locate actions work with Enter.
      const thumb = panel.locator(".artifact-thumb").first();
      await expect.poll(() => thumb.isEnabled()).toBe(true);
      await thumb.focus();
      await page!.keyboard.press("Enter");
      const viewer = page!.locator(".media-viewer");
      await viewer.waitFor({ timeout: 10_000 });
      await expect(
        viewer.evaluate(
          (node) =>
            node instanceof HTMLDialogElement &&
            node.open &&
            node.matches(":modal"),
        ),
      ).resolves.toBe(true);
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.getAttribute("aria-label"),
          ),
        )
        .toBe("Close viewer");
      // Arrow keys traverse the gallery; a boundary key does nothing.
      await page!.keyboard.press("ArrowLeft");
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "hero.png",
      );
      await page!.keyboard.press("ArrowRight");
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "alt.png",
      );
      await page!.keyboard.press("ArrowLeft");
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "hero.png",
      );
      const nextImage = viewer.getByRole("button", { name: "Next image" });
      await nextImage.focus();
      await page!.keyboard.press("Enter");
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "alt.png",
      );
      const showInChat = viewer.getByRole("button", { name: "Show in chat" });
      await showInChat.focus();
      await page!.keyboard.press("Enter");
      await viewer.waitFor({ state: "detached", timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.getAttribute("data-located"),
          ),
        )
        .toBe("true");

      // A file row opens the preview sheet. Tab is trapped in the sheet and
      // Shift+Tab wraps, while Escape closes it back to the row.
      await panel.locator(".artifact-chip").filter({ hasText: "Files" }).focus();
      await page!.keyboard.press("Enter");
      const fileRow = panel
        .locator(".artifact-file")
        .filter({ hasText: "auth.ts" });
      await fileRow.focus();
      await page!.keyboard.press("Enter");
      const preview = page!.locator(".artifact-preview-sheet");
      await preview.waitFor({ timeout: 10_000 });
      await expect(
        preview.evaluate(
          (node) =>
            node instanceof HTMLDialogElement &&
            node.open &&
            node.matches(":modal"),
        ),
      ).resolves.toBe(true);
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.getAttribute("aria-label"),
          ),
        )
        .toBe("Close preview");
      await page!.keyboard.press("Shift+Tab");
      await expect
        .poll(() =>
          page!.evaluate(() =>
            Boolean(document.activeElement?.closest(".artifact-preview-sheet")),
          ),
        )
        .toBe(true);
      const previewLocate = preview.getByRole("button", { name: "Show in chat" });
      await previewLocate.focus();
      await page!.keyboard.press("Enter");
      await preview.waitFor({ state: "detached", timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.getAttribute("data-located"),
          ),
        )
        .toBe("true");
      // Move focus back into the panel's own controls; the preview is closed.
      const filesChip = panel.locator(".artifact-chip").filter({ hasText: "Files" });
      await filesChip.focus();

      // At phone width the Inspector becomes a modal dialog that traps Tab and
      // closes on Escape, returning focus to the topbar toggle.
      await page!.setViewportSize({ width: 390, height: 844 });
      const drawer = page!.locator("#session-inspector");
      await expect
        .poll(() => drawer.getAttribute("role"), { timeout: 5_000 })
        .toBe("dialog");
      await filesChip.focus();
      await page!.keyboard.press("Tab");
      await expect
        .poll(() =>
          page!.evaluate(() =>
            Boolean(document.activeElement?.closest("#session-inspector")),
          ),
        )
        .toBe(true);
      await page!.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden", timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.classList.contains("topbar-inspector"),
          ),
        )
        .toBe(true);
      // Reopen from the keyboard on the overlay, then locate a file.
      await page!.keyboard.press("Enter");
      await drawer.waitFor({ timeout: 10_000 });
      const reopenedArtifactsTab = drawer.getByRole("tab", {
        name: /^Artifacts/,
      });
      await reopenedArtifactsTab.focus();
      if ((await reopenedArtifactsTab.getAttribute("aria-selected")) !== "true") {
        await page!.keyboard.press("Enter");
      }
      await panel.waitFor({ timeout: 10_000 });
      await panel.locator(".artifact-chip").filter({ hasText: "Files" }).focus();
      await page!.keyboard.press("Enter");
      await panel.locator(".artifact-file").filter({ hasText: "auth.ts" }).focus();
      await page!.keyboard.press("Enter");
      const mobilePreview = page!.locator(".artifact-preview-sheet");
      await mobilePreview.waitFor({ timeout: 10_000 });
      const mobileLocate = mobilePreview.getByRole("button", {
        name: "Show in chat",
      });
      await mobileLocate.focus();
      await page!.keyboard.press("Enter");
      await drawer.waitFor({ state: "hidden", timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.getAttribute("data-located"),
          ),
        )
        .toBe("true");
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("single-door Inspector", () => {
  it("switches tabs in place and keeps each tab's state", async () => {
    const messagesRoute = await installArtifactFixture(Date.now());
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const toggle = page!.getByRole("button", { name: /^Inspector/ });
      await toggle.waitFor({ timeout: 10_000 });
      const inspector = page!.locator("#session-inspector");
      await inspector.waitFor({ timeout: 10_000 });

      // The topbar has one control for both panels.
      await expect(
        page!.getByRole("button", { name: "Details", exact: true }).count(),
      ).resolves.toBe(0);
      await expect(
        page!.getByRole("button", { name: /^Artifacts/ }).count(),
      ).resolves.toBe(0);

      const detailsTab = inspector.getByRole("tab", { name: "Details" });
      const artifactsTab = inspector.getByRole("tab", { name: /^Artifacts/ });
      await expect(detailsTab.getAttribute("aria-selected")).resolves.toBe(
        "true",
      );
      await expect(page!.locator("#session-details").isVisible()).resolves.toBe(
        true,
      );
      await expect(
        page!.locator("#session-artifacts").isVisible(),
      ).resolves.toBe(false);
      await expect(detailsTab.getAttribute("aria-controls")).resolves.toBe(
        "session-details",
      );
      await expect(artifactsTab.getAttribute("aria-controls")).resolves.toBe(
        "session-artifacts",
      );

      // Start an inline Details form, then switch to Artifacts.
      await page!.getByRole("button", { name: "Rename", exact: true }).click();
      await page!.locator("#session-rename-input").fill("Draft keeps");
      await page!.evaluate(() => {
        const body = document.querySelector<HTMLElement>(
          "#session-details .chat-details-body",
        );
        if (body) body.scrollTop = 240;
      });
      // The hidden Artifacts tab has not mounted its panel or fetched images.
      await expect(
        page!.locator("#session-artifacts .artifact-thumb").count(),
      ).resolves.toBe(0);
      await artifactsTab.click();
      await expect(artifactsTab.getAttribute("aria-selected")).resolves.toBe(
        "true",
      );
      await expect(
        page!.locator("#session-details").isVisible(),
      ).resolves.toBe(false);
      await expect(
        page!.locator("#session-artifacts").isVisible(),
      ).resolves.toBe(true);

      // Artifacts filter and search stay in this panel while hidden.
      await page!.locator("#session-artifacts .artifact-search-input").fill("hero");
      await expect(
        page!.locator("#session-artifacts .artifact-thumb").count(),
      ).resolves.toBe(1);

      await detailsTab.click();
      await page!.locator("#session-details").waitFor();
      await expect(page!.locator("#session-rename-input").inputValue()).resolves.toBe(
        "Draft keeps",
      );
      const restoredDetailsScroll = await page!
        .locator("#session-details .chat-details-body")
        .evaluate((node) => node.scrollTop);
      expect(restoredDetailsScroll).toBeGreaterThan(100);

      // Escape cancels the inline form even when focus left the form, and
      // does not close the Inspector.
      await page!.locator("#session-inspector .session-inspector-close").focus();
      await page!.keyboard.press("Escape");
      await expect(page!.locator("#session-rename-input").count()).resolves.toBe(
        0,
      );
      await expect(inspector.isVisible()).resolves.toBe(true);

      // The Artifacts tab kept its search text.
      await artifactsTab.click();
      await expect(
        page!.locator("#session-artifacts .artifact-search-input").inputValue(),
      ).resolves.toBe("hero");
      await expect(
        page!.locator("#session-artifacts .artifact-thumb").count(),
      ).resolves.toBe(1);
      await expect(
        artifactsTab.locator(".session-inspector-tab-count").innerText(),
      ).resolves.toBe("5");

      // Arrow keys move between tabs and the inactive panel is hidden.
      await detailsTab.focus();
      await page!.keyboard.press("ArrowRight");
      await expect(artifactsTab.getAttribute("aria-selected")).resolves.toBe(
        "true",
      );
      await expect(
        page!.locator("#session-details").isVisible(),
      ).resolves.toBe(false);

      // Toggling the topbar control closes, then reopens the last tab.
      await toggle.click();
      await inspector.waitFor({ state: "hidden" });
      await toggle.click();
      await inspector.waitFor();
      await expect(artifactsTab.getAttribute("aria-selected")).resolves.toBe(
        "true",
      );
      await expect(
        page!.locator("#session-artifacts").isVisible(),
      ).resolves.toBe(true);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("honors deep links to either Inspector tab and legacy panel links", async () => {
    const inspector = page!.locator("#session-inspector");
    for (const [query, tab] of [
      ["?inspector=artifacts", "artifacts"],
      ["?inspector=details", "details"],
      ["?inspector=1&tab=artifacts", "artifacts"],
      ["?artifacts=1", "artifacts"],
      ["?details=1", "details"],
    ] as const) {
      await page!.goto(
        `${BASE_URL}/sessions/desktop-opencode%3Ases_auth${query}`,
        { waitUntil: "domcontentloaded" },
      );
      await inspector.waitFor({ timeout: 15_000 });
      await expect(
        inspector
          .getByRole("tab", { name: tab === "details" ? "Details" : /^Artifacts/ })
          .getAttribute("aria-selected"),
      ).resolves.toBe("true");
      await expect(
        page!.locator(`#session-${tab}`).isVisible(),
      ).resolves.toBe(true);
    }
  });

  it("turns the open desktop column into a focused overlay on narrow resize", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    await openSession("Fix auth race in gateway");
    const inspector = page!.locator("#session-inspector");
    await inspector.waitFor({ timeout: 10_000 });
    await page!.locator(".chat-composer textarea").focus();

    await page!.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => inspector.getAttribute("role")).toBe("dialog");
    await expect.poll(() => inspector.getAttribute("aria-modal")).toBe("true");
    await expect
      .poll(() => page!.evaluate(() => document.activeElement?.getAttribute("aria-label")))
      .toBe("Close inspector");
    const style = await page!.evaluate(() => {
      const sheet = document.getElementById("session-inspector")!;
      const tab = sheet.querySelector<HTMLElement>("[role=tab]")!;
      const rect = sheet.getBoundingClientRect();
      return {
        modal: sheet instanceof HTMLDialogElement && sheet.matches(":modal"),
        tabHeight: Math.round(tab.getBoundingClientRect().height),
        borderLeft: getComputedStyle(sheet).borderLeftWidth,
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        bottom: Math.round(rect.bottom),
      };
    });
    expect(style.modal).toBe(true);
    expect(style.tabHeight).toBeGreaterThanOrEqual(44);
    expect(style.borderLeft).toBe("0px");
    expect(style.left).toBe(0);
    expect(style.width).toBe(390);
    expect(style.bottom).toBe(844);
  });

  it("keeps overlay history clean across Back, Forward, and close", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await openSession("Fix auth race in gateway");
    await page!.getByRole("button", { name: /^Inspector/ }).click();
    const inspector = page!.locator("#session-inspector");
    await inspector.waitFor({ timeout: 10_000 });
    expect(new URL(page!.url()).search).toContain("inspector=details");

    await page!.goBack();
    await inspector.waitFor({ state: "hidden" });
    expect(new URL(page!.url()).search).not.toContain("inspector");

    await page!.goForward();
    await inspector.waitFor({ timeout: 10_000 });
    await page!.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    expect(new URL(page!.url()).search).not.toContain("inspector");

    // Closing a restored Inspector entry goes Back to the prior chat entry,
    // so one more Back leaves chat for the Sessions list.
    await page!.goBack();
    await expect.poll(() => new URL(page!.url()).pathname).toBe("/sessions");
  });
});

describe("agent activity", () => {
  it("uses a brain for reasoning and an eye for reading", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    await openSession("Fix auth race in gateway");
    const activity = page!.locator(".agent-activity").first();
    await activity.waitFor({ timeout: 10_000 });
    await activity.locator(".agent-activity-toggle").click();
    await activity.locator(".activity-tile").first().waitFor({ timeout: 15_000 });
    const icons = await activity
      .locator(".activity-tile")
      .evaluateAll((tiles) =>
        tiles.map((tile) => tile.getAttribute("data-icon")),
      );
    expect(icons).toContain("brain");
    expect(icons).toContain("eye");
    const colors = await activity
      .locator(".activity-tile svg")
      .evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).color),
      );
    expect(new Set(colors).size).toBe(colors.length);
    const thinkColor = await activity
      .locator('.activity-tile[data-kind="think"] svg')
      .evaluate((node) => getComputedStyle(node).color);
    const editColor = await activity
      .locator('.activity-tile[data-kind="edit"] svg')
      .evaluate((node) => getComputedStyle(node).color);
    expect(editColor).not.toBe(thinkColor);

    const editTile = activity.locator('.activity-tile[data-kind="edit"]').first();
    await editTile.click();
    const diff = activity.locator(".activity-diff");
    await diff.waitFor({ timeout: 15_000 });
    expect(await diff.locator(".activity-diff-head").innerText()).toContain(
      "auth.ts",
    );
    expect(await diff.locator(".activity-diff-head").innerText()).toContain(
      "+1 −1",
    );
    expect(await diff.locator(".activity-diff-line.remove").innerText()).toContain(
      "const token = rotate();",
    );
    expect(await diff.locator(".activity-diff-line.add").innerText()).toContain(
      "const token = rotateOnce();",
    );
    expect(await diff.locator(".activity-diff-line.context").count()).toBe(1);
    expect(
      await diff.locator(".activity-diff-body").getAttribute("role"),
    ).toBe("group");
  });
});

describe("composer layout", () => {
  it("keeps the composer to one row with icon actions at 1440", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    await openSession("Fix auth race in gateway");

    const chip = page!.getByRole("button", { name: /Model and agent/ });
    await chip.waitFor({ state: "visible", timeout: 15_000 });
    // The three fields live in the sheet; Attach is the only inline tool.
    expect(
      await page!.locator(".composer-options").isVisible(),
    ).toBe(false);
    await page!
      .getByRole("button", { name: "Attach", exact: true })
      .waitFor({ state: "visible", timeout: 15_000 });
    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();
    for (const name of ["Suggest", "Undo last turn"]) {
      await page!
        .locator(".composer-tools-menu")
        .getByRole("button", { name })
        .waitFor({ state: "visible", timeout: 15_000 });
    }
    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();

    await chip.click();
    const sheet = page!.getByRole("dialog", { name: "Model & agent" });
    await sheet.waitFor({ state: "visible", timeout: 3_000 });
    for (const name of ["Agent", "Model", "Reasoning"]) {
      await sheet
        .getByRole("combobox", { name })
        .waitFor({ state: "visible", timeout: 3_000 });
    }
    await page!.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden", timeout: 3_000 });

    const bar = page!.locator(".chat-composer-bar");
    const height = await bar.evaluate(
      (element) => Math.round(element.getBoundingClientRect().height),
    );
    expect(height).toBeLessThanOrEqual(56);
    expect(
      await bar.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBe(0);

    // The chip names the agent and the model at rest; the tools sit beside it
    // so the wide-row gap stays on the right, and Send keeps its text label.
    const chipText = (await chip.textContent())?.replace(/\s+/g, " ") ?? "";
    expect(chipText).toContain("Build");
    expect(chipText).toContain("Claude Sonnet");
    const geometry = await bar.evaluate((element) => {
      const box = (selector: string) => {
        const node = element.querySelector(selector);
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return {
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      };
      const send = element.querySelector(".composer-send");
      return {
        chip: box(".composer-context-chip"),
        tools: box(".composer-inline-tools"),
        actions: box(".composer-actions"),
        send: box(".composer-send"),
        sendText: send?.textContent?.trim() ?? "",
        sendIcon: Boolean(send?.querySelector("svg")),
        barRight: Math.round(element.getBoundingClientRect().right),
      };
    });
    expect(geometry.chip).not.toBeNull();
    expect(geometry.tools).not.toBeNull();
    expect(geometry.tools!.left - geometry.chip!.right).toBeLessThanOrEqual(8);
    expect(geometry.send).not.toBeNull();
    expect(geometry.send!.width).toBeGreaterThanOrEqual(88);
    expect(geometry.send!.height).toBe(44);
    expect(geometry.sendText).toBe("Send");
    expect(geometry.sendIcon).toBe(false);
    expect(geometry.send!.right).toBe(geometry.barRight);

    // Legibility guard: the chip is 12px with an 8px control radius, and the
    // bar icons render at 20px, not the old 16px faint glyphs.
    expect(
      await chip.evaluate((element) => getComputedStyle(element).fontSize),
    ).toBe("12px");
    expect(
      await chip.evaluate((element) => getComputedStyle(element).borderRadius),
    ).toBe("8px");
    const iconWidth = await page!
      .locator(".composer-icon svg")
      .first()
      .evaluate((element) => Math.round(element.getBoundingClientRect().width));
    expect(iconWidth).toBe(20);
  });

  it("keeps model selection editable while a steerable run is active", async () => {
    const ref = "desktop-opencode:ses_rust";
    const refPattern = /\/api\/v1\/sessions\/desktop-opencode(?:%3A|:)ses_rust(?:\?.*)?$/;

    // The fake provider reports the session idle. Make the client see the
    // provider's running state without starting a real turn, so the assertion
    // targets the composer's lock rather than a slow fixture.
    await page!.route(refPattern, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ response, json: { ...body, status: "running" } });
    });
    await page!.route(
      /\/api\/v1\/providers\/desktop-opencode\/options$/,
      async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as {
          models: Array<{ id: string; label: string; provider?: string }>;
        };
        await route.fulfill({
          response,
          json: {
            ...body,
            models: [
              ...body.models,
              {
                id: "commandcode/deepseek-v4.1-flash",
                label: "DeepSeek V4.1 Flash",
                provider: "commandcode",
              },
            ],
          },
        });
      },
    );

    await openSession("Port hub to Rust");
    await page!.locator(".chat-composer-bar.running").waitFor({ timeout: 15_000 });

    const chip = page!.getByRole("button", { name: /Model and agent/ });
    await chip.waitFor({ timeout: 15_000 });
    await chip.click();
    const sheet = page!.getByRole("dialog", { name: "Model & agent" });
    await sheet.waitFor({ timeout: 3_000 });

    // A steerable run keeps every selector editable and says when the change
    // takes effect. The provider applies it from its next model call.
    for (const name of ["Agent", "Model"]) {
      await expect(
        sheet.getByRole("combobox", { name }).isEnabled(),
      ).resolves.toBe(true);
    }
    await expect(
      sheet.locator(".composer-sheet-note").textContent(),
    ).resolves.toBe("Applies from the next model call.");

    // The note is longer than the old copy; keep the sheet and the footer
    // inside the viewport at every supported width.
    for (const width of [1440, 1024, 390, 320]) {
      await page!.setViewportSize({ width, height: 900 });
      await page!.waitForTimeout(80);
      const overflow = await page!.evaluate(() => {
        const note = document.querySelector(".composer-sheet-note");
        const dialog = document.getElementById("composer-context-sheet");
        return {
          document: document.documentElement.scrollWidth - window.innerWidth,
          note: note ? note.scrollWidth - note.clientWidth : 0,
          sheet: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
        };
      });
      expect(overflow.document, `${width}px document`).toBeLessThanOrEqual(0);
      expect(overflow.note, `${width}px note`).toBeLessThanOrEqual(0);
      expect(overflow.sheet, `${width}px sheet`).toBeLessThanOrEqual(0);
    }
    await page!.setViewportSize({ width: 1280, height: 900 });
    // Crossing from the phone sheet to the desktop layout dismisses it by
    // design; reopen before changing the selection.
    await sheet.waitFor({ state: "hidden", timeout: 3_000 });
    await chip.click();
    await sheet.waitFor({ timeout: 3_000 });

    const selectionResponse = page!
      .waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response
            .url()
            .includes(`/api/v1/sessions/${encodeURIComponent(ref)}/selection`),
      )
      .catch(() => undefined);
    await sheet
      .getByRole("combobox", { name: "Model" })
      .selectOption({ label: "DeepSeek V4.1 Flash" });
    const response = await selectionResponse;
    expect(response).toBeDefined();
    expect(response?.ok()).toBe(true);
    expect(response?.request().postDataJSON()).toEqual({
      model: "commandcode/deepseek-v4.1-flash",
    });

    // Restore the fixture model for the tests that follow this one.
    await page!.request.post(
      `${BASE_URL}/api/v1/sessions/${encodeURIComponent(ref)}/selection`,
      {
        headers: { Authorization: `Bearer ${TOKEN}` },
        data: { model: "commandcode/claude-sonnet" },
      },
    );
  });

  it("selects a model from the Hermes provider catalog", async () => {
    await openSession("Deploy the collector to the Pi");

    const chip = page!.getByRole("button", { name: /Model and agent/ });
    await chip.waitFor({ timeout: 15_000 });
    await chip.click();
    const sheet = page!.getByRole("dialog", { name: "Model & agent" });
    await sheet.waitFor({ timeout: 3_000 });

    const model = sheet.getByRole("combobox", { name: "Model" });
    await expect(model.inputValue()).resolves.toBe("hermes/hermes-local");

    const selectionResponse = page!
      .waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response
            .url()
            .includes(
              `/api/v1/sessions/${encodeURIComponent("rpi-hermes:hs_ops")}/selection`,
            ),
      )
      .catch(() => undefined);
    await model.selectOption({ label: "hermes-fast" });
    const response = await selectionResponse;
    expect(response).toBeDefined();
    expect(response?.ok()).toBe(true);
    expect(response?.request().postDataJSON()).toEqual({
      model: "hermes/hermes-fast",
    });

    // Restore the fixture model for the tests that follow this one.
    await page!.request.post(
      `${BASE_URL}/api/v1/sessions/${encodeURIComponent("rpi-hermes:hs_ops")}/selection`,
      {
        headers: { Authorization: `Bearer ${TOKEN}` },
        data: { model: "hermes/hermes-local" },
      },
    );
  });

  it("keeps the action cluster fixed when the draft status appears", async () => {
    await clearSessionHistory();
    await page!.setViewportSize({ width: 1200, height: 900 });
    await openSession("Fix auth race in gateway");
    await page!.waitForTimeout(300);
    const before = await page!.evaluate(() => {
      const actions = document
        .querySelector(".composer-actions")!
        .getBoundingClientRect();
      return {
        left: Math.round(actions.left),
        right: Math.round(actions.right),
      };
    });

    await page!.locator(".chat-composer textarea").fill("Status layout check");
    await page!.waitForFunction(
      () =>
        document.querySelector(".composer-hint")?.textContent?.trim() ===
        "Draft saved",
      undefined,
      { timeout: 15_000 },
    );
    const after = await page!.evaluate(() => {
      const actions = document
        .querySelector(".composer-actions")!
        .getBoundingClientRect();
      return {
        left: Math.round(actions.left),
        right: Math.round(actions.right),
        hint: document.querySelector(".composer-hint")?.textContent?.trim(),
      };
    });
    expect(after.left).toBe(before.left);
    expect(after.right).toBe(before.right);
    expect(after.hint).toBe("Draft saved");

    const token = await page!.evaluate(() =>
      sessionStorage.getItem("oktoso-token"),
    );
    await page!.request.delete(
      `${BASE_URL}/api/v1/sessions/${encodeURIComponent("desktop-opencode:ses_auth")}/draft`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
  });

  it("collapses icons before the running composer overflows", async () => {
    const sessionRoute = /\/api\/v1\/sessions\/[^/]+$/;
    await page!.route(sessionRoute, async (handler) => {
      const response = await handler.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      body.status = "running";
      await handler.fulfill({ response, json: body });
    });
    try {
      await openSession("Fix auth race in gateway");
      await page!
        .getByRole("button", { name: "Interrupt the running agent" })
        .waitFor({ timeout: 15_000 });
      for (const width of [1200, 1000, 800, 760]) {
        await page!.setViewportSize({ width, height: 900 });
        await page!.waitForTimeout(250);
        const metrics = await page!.evaluate(() => {
          const bar = document.querySelector(".chat-composer-bar");
          const icons = [...document.querySelectorAll(".composer-icon")];
          const send = document.querySelector(".composer-send");
          const model = document.querySelector(".composer-context-model");
          const sendRect = send?.getBoundingClientRect();
          return {
            overflow: bar
              ? bar.scrollWidth - bar.clientWidth
              : -1,
            visibleIcons: icons.filter(
              (icon) => icon.getClientRects().length > 0,
            ).length,
            send: sendRect
              ? {
                  width: Math.round(sendRect.width),
                  height: Math.round(sendRect.height),
                  text: send?.textContent?.trim(),
                }
              : null,
            modelVisible: model
              ? getComputedStyle(model).display !== "none"
              : false,
          };
        });
        expect(metrics.overflow).toBe(0);
        // Attach is the only inline tool above 1100px; it moves into `⋯`
        // with the other occasional actions below it.
        expect(metrics.visibleIcons).toBe(width > 1100 ? 1 : 0);
        // Send stays a full text target while the running actions are out.
        expect(metrics.send?.width).toBeGreaterThanOrEqual(88);
        expect(metrics.send?.height).toBe(44);
        expect(metrics.send?.text).toBe("Steer");
        // A running turn drops the model from the chip below 1100px.
        expect(metrics.modelVisible).toBe(width > 1100);
      }
    } finally {
      await page!.unroute(sessionRoute);
    }
  });

  it("floats the jump over the transcript without taking layout height", async () => {
    await openSession("Refactor session index");
    const panel = page!.locator(".chat-panel");
    await page!.locator(".chat-message").first().waitFor({ timeout: 15_000 });
    await page!.waitForFunction(
      () => {
        const element = document.querySelector(".chat-panel");
        return Boolean(element && element.scrollHeight > element.clientHeight + 8);
      },
      undefined,
      { timeout: 15_000 },
    );
    const before = await page!.evaluate(() => {
      const panel = document.querySelector(".chat-panel")!.getBoundingClientRect();
      const composer = document
        .querySelector(".chat-composer-wrap")!
        .getBoundingClientRect();
      return {
        panelHeight: Math.round(panel.height),
        composerTop: Math.round(composer.top),
      };
    });

    await panel.evaluate((element) => {
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
      element.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    const jump = page!.locator(".chat-jump-float");
    await expect
      .poll(() => jump.getAttribute("data-visible"), { timeout: 15_000 })
      .toBe("true");
    // Let the opacity/translate transition settle before measuring.
    await page!.waitForTimeout(250);
    const geometry = await page!.evaluate(() => {
      const panel = document.querySelector(".chat-panel")!.getBoundingClientRect();
      const button = document.querySelector(".chat-jump-float")!;
      const buttonRect = button.getBoundingClientRect();
      const composer = document
        .querySelector(".chat-composer-wrap")!
        .getBoundingClientRect();
      return {
        panelHeight: Math.round(panel.height),
        panelBottom: Math.round(panel.bottom),
        buttonPosition: getComputedStyle(button).position,
        buttonTop: Math.round(buttonRect.top),
        buttonBottom: Math.round(buttonRect.bottom),
        composerTop: Math.round(composer.top),
      };
    });
    expect(geometry.buttonPosition).toBe("absolute");
    expect(geometry.panelHeight).toBe(before.panelHeight);
    expect(geometry.composerTop).toBe(before.composerTop);
    expect(geometry.buttonTop).toBeLessThan(geometry.panelBottom);
    expect(geometry.buttonBottom).toBeLessThanOrEqual(geometry.panelBottom);
  });

  it("keeps the bottom pinned while the composer grows", async () => {
    await openSession("Refactor session index");
    const panel = page!.locator(".chat-panel");
    await page!.locator(".chat-message").first().waitFor({ timeout: 15_000 });
    await page!.waitForFunction(
      () => {
        const element = document.querySelector(".chat-panel");
        return Boolean(element && element.scrollHeight > element.clientHeight + 8);
      },
      undefined,
      { timeout: 15_000 },
    );
    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await page!.waitForTimeout(200);
    const composer = page!.locator(".chat-composer textarea");
    const beforeHeight = await page!
      .locator(".chat-composer-wrap")
      .evaluate((element) => Math.round(element.getBoundingClientRect().height));

    await composer.fill("one\ntwo\nthree\nfour\nfive");
    await expect
      .poll(
        () =>
          page!.evaluate(() => {
            const element = document.querySelector(".chat-panel")!;
            return (
              element.scrollTop + element.clientHeight >=
              element.scrollHeight - 2
            );
          }),
        { timeout: 2_000 },
      )
      .toBe(true);
    expect(await page!.locator(".chat-jump-float").getAttribute("data-visible")).toBe(
      "false",
    );
    expect(
      await page!
        .locator(".chat-composer-wrap")
        .evaluate((element) => Math.round(element.getBoundingClientRect().height)),
    ).toBeGreaterThan(beforeHeight);
    const gap = await page!.evaluate(() => {
      const panel = document.querySelector(".chat-panel")!;
      const last = panel.lastElementChild;
      if (!last) return -1;
      return Math.round(
        panel.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom,
      );
    });
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThan(16);
    await composer.fill("");
  });

});

describe("answered questions", () => {
  it("renders single and multiple answers outside the activity", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_answered_questions",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "tool",
            id: "call_e2e_single_question",
            name: "question",
            status: "completed",
            input: {
              questions: [
                {
                  header: "Scope",
                  question: "Which changes should I keep?",
                },
              ],
            },
            metadata: { answers: [["Composer", "G2 bridge"]] },
            startedAt: now - 2_000,
            completedAt: now - 1_000,
          },
          {
            type: "tool",
            id: "call_e2e_multiple_question",
            name: "question",
            status: "completed",
            input: {
              questions: [
                { header: "Files", question: "Restore the changed files?" },
                { header: "Commit", question: "Sign the commit?" },
              ],
            },
            metadata: { answers: [["No"], ["Yes"]] },
            startedAt: now - 1_000,
            completedAt: now,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const cards = page!.locator(".question-answer");
      await cards.nth(1).waitFor({ state: "visible", timeout: 15_000 });
      expect(await cards.count()).toBe(2);

      const single = await cards.nth(0).innerText();
      expect(single).toContain("Which changes should I keep?");
      expect(single).toContain("Composer");
      expect(single).toContain("G2 bridge");

      const multiple = await cards.nth(1).innerText();
      expect(multiple).toContain("Restore the changed files?");
      expect(multiple).toContain("Sign the commit?");
      expect(multiple).toContain("No");
      expect(multiple).toContain("Yes");
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("pending tool questions", () => {
  it("renders a multi-select provider question with full text, option details, and custom answers", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const questionText =
      "Current state is healthy: robot running flashed build, Wi-Fi up, audio ready, decode_ret=0, DND off. Branch feat/stock-tone-parity is ahead of main. What should we do next?";
    const attentionItem = {
      id: "desktop-opencode:form:ses_auth:frm_multiselect",
      sessionRef: "desktop-opencode:ses_auth",
      type: "question",
      priority: "blocking",
      title: "Robot follow-up",
      summary: "Questions · 1 field needs an answer",
      createdAt: Date.now() - 60_000,
      actions: [
        { id: "answer", label: "Submit answer", style: "primary" },
        { id: "dismiss", label: "Cancel request", style: "danger" },
      ],
      fields: [
        {
          id: "q0",
          label: "Next step",
          required: true,
          description: questionText,
          type: "multiselect",
          custom: true,
          options: [
            {
              value: "dock",
              label: "Implement dock/popup FSM (Recommended)",
              description:
                "Make robot clips trigger automatically: hotplug detection, poses, sequences, and mount prompts.",
            },
            {
              value: "merge",
              label: "Merge branch to main first",
              description:
                "Merge the verified branch and tag the audio build.",
            },
          ],
        },
      ],
    };
    const attentionRoute = /\/api\/v1\/attention(?:\?|$)/;
    const answerRoute = "**/api/v1/attention/*/actions/answer";
    let posted: { fields?: Record<string, unknown> } | undefined;
    await page.route(attentionRoute, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [attentionItem] }),
      });
    });
    await page.route(answerRoute, async (route) => {
      posted = route.request().postDataJSON() as {
        fields?: Record<string, unknown>;
      };
      await route.fulfill({ status: 204, body: "" });
    });
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await openSession("Fix auth race in gateway");
      const card = page
        .locator(".chat-inline-attention .attention-card")
        .filter({ hasText: questionText });
      await card.waitFor({ timeout: 15_000 });
      const geometry = await card.evaluate((element) => {
        const question = element.querySelector(".attention-question");
        const firstChoice = element.querySelector(".attention-choice");
        const questionRect = question?.getBoundingClientRect();
        const choiceRect = firstChoice?.getBoundingClientRect();
        return {
          questionText: question?.textContent ?? "",
          questionLines: question
            ? Math.round(
                (questionRect?.height ?? 0) /
                  Number.parseFloat(getComputedStyle(question).lineHeight),
              )
            : 0,
          questionBottom: Math.round(questionRect?.bottom ?? 0),
          firstChoiceTop: Math.round(choiceRect?.top ?? 0),
          descriptions: element.querySelectorAll(".attention-choice-desc")
            .length,
          choices: element.querySelectorAll(".attention-choice").length,
          checkboxes: element.querySelectorAll(
            '.attention-choice input[type="checkbox"]',
          ).length,
          help: element.querySelector(".attention-help")?.textContent ?? "",
        };
      });
      expect(geometry.questionText).toBe(questionText);
      expect(geometry.questionLines).toBeGreaterThan(2);
      expect(geometry.questionBottom).toBeLessThanOrEqual(geometry.firstChoiceTop);
      expect(geometry.descriptions).toBe(2);
      expect(geometry.help).toContain("one or more");
      expect(geometry.choices).toBe(3);
      expect(geometry.checkboxes).toBe(3);

      const option = card
        .locator(".attention-choice")
        .filter({ hasText: "Implement dock/popup FSM" })
        .locator('input[type="checkbox"]');
      await option.check();
      const custom = card
        .locator(".attention-choice")
        .filter({ hasText: "Type your own answer" });
      await custom.locator('input[type="checkbox"]').check();
      await card
        .getByRole("textbox", { name: "Your answer for Next step" })
        .fill("Ship a small hotfix instead.");
      await card.getByRole("button", { name: "Submit answer" }).click();
      await expect.poll(() => posted?.fields).toEqual({
        q0: ["dock", "Ship a small hotfix instead."],
      });
    } finally {
      await page.unroute(attentionRoute);
      await page.unroute(answerRoute);
    }
  });

  it("renders a pending question tool as an inline form and sends answers", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    const prompt = {
      sessionRef: "desktop-opencode:ses_auth",
      messageId: "msg_e2e_pending_question",
      revision: "rev_e2e_pending",
      askedAt: Date.now() - 1_000,
      generatedAt: Date.now(),
      questions: [
        {
          id: "msg_e2e_pending_question:tool:0",
          text: "Which direction should I take?",
          context: "Direction",
          kind: "choice",
          choices: [
            {
              id: "msg_e2e_pending_question:tool:0:0",
              label: "Fast",
              text: "Fast path",
              kind: "choice",
              source: "explicit",
            },
          ],
          allowsFreeText: false,
          allowsVoice: false,
          multiSelect: false,
          risk: "normal",
          confidence: "high",
          source: "explicit",
        },
        {
          id: "msg_e2e_pending_question:tool:1",
          text: "What should we call it?",
          context: "Name",
          kind: "freeform",
          choices: [],
          allowsFreeText: true,
          allowsVoice: false,
          multiSelect: false,
          risk: "normal",
          confidence: "high",
          source: "explicit",
        },
      ],
    };
    const questionRoute = /\/api\/v1\/sessions\/[^/]+\/question$/;
    await current.route(questionRoute, async (route) => {
      await route.fulfill({ status: 200, json: { data: prompt } });
    });
    let posted: Record<string, unknown> | undefined;
    await current.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      posted = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    try {
      await openSession("Fix auth race in gateway");
      const card = current
        .locator(".chat-inline-attention .attention-card")
        .filter({ hasText: "Which direction should I take?" });
      await card.waitFor({ timeout: 15_000 });
      expect(await card.innerText()).toContain("Which direction should I take?");
      expect(await card.innerText()).toContain("What should we call it?");

      await card.getByLabel("Fast").check();
      await card.getByRole("textbox", { name: /Name/ }).fill("Atlas");
      await card.getByRole("button", { name: "Send 2 answers" }).click();
      await expect.poll(() => posted).toEqual({
        text: "1. Fast path\n2. Atlas",
        answers: [
          {
            questionId: "msg_e2e_pending_question:tool:0",
            messageId: "msg_e2e_pending_question",
            revision: "rev_e2e_pending",
            choiceId: "msg_e2e_pending_question:tool:0:0",
            source: "choice",
          },
          {
            questionId: "msg_e2e_pending_question:tool:1",
            messageId: "msg_e2e_pending_question",
            revision: "rev_e2e_pending",
            source: "text",
          },
        ],
      });
    } finally {
      await current.unroute(questionRoute);
      await current.unroute("**/api/v1/sessions/*/messages");
    }
  });
});

describe("markup rendering", () => {
  it("fences tool markup, keeps code fences, and toggles raw source", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_markup",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "text",
            text: `Here is the tool output:

<untrusted_tool_result>
{"ok":true}
<video src="clip.mp4"></video>
</untrusted_tool_result>

Inline <b>bold</b> stays literal.

\`\`\`ts
const value = 1;
\`\`\``,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const message = page!
        .locator(".chat-message")
        .filter({ hasText: "Here is the tool output:" })
        .last();
      const output = message.locator(".output-block");
      await output.waitFor({ timeout: 15_000 });

      expect(await output.locator(".output-head").textContent()).toContain(
        "Tool output",
      );
      expect(await output.locator("pre").innerText()).toContain(
        "untrusted_tool_result",
      );
      expect(await output.locator("h1, h2").count()).toBe(0);
      await expect
        .poll(
          () => output.locator(".output-media video, .media-missing").count(),
          { timeout: 10_000 },
        )
        .toBeGreaterThan(0);
      expect(await message.locator(".code-block").count()).toBe(1);
      await expect
        .poll(() => message.locator(".code-block .tok-k").count(), {
          timeout: 20_000,
        })
        .toBeGreaterThan(0);
      expect(
        await message.getByText("<b>bold</b>", { exact: false }).count(),
      ).toBe(1);
      expect(await message.locator("b").count()).toBe(0);

      await message.getByRole("button", { name: "View source" }).click();
      const source = message.locator(".message-source pre");
      await source.waitFor({ timeout: 10_000 });
      expect(await source.innerText()).toContain("<untrusted_tool_result>");
      expect(await source.innerText()).toContain("```ts");

      await message.getByRole("button", { name: "View rendered" }).click();
      await output.waitFor({ timeout: 10_000 });
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("read-only session composer", () => {
  it("replaces the composer with a compact read-only note", async () => {
    const ref = "rpi-hermes:hs_ops";
    const refPath = encodeURIComponent(ref);
    const sessionsRoute = /\/api\/v1\/sessions(?:\?|$)/;
    const sessionRoute = /\/api\/v1\/sessions\/[^/]+$/;
    await page!.route(sessionsRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: Array<Record<string, unknown>> };
      body.data = body.data.map((item) =>
        item.ref === ref
          ? { ...item, origin: "telegram", readOnly: true }
          : item,
      );
      await route.fulfill({ response, json: body });
    });
    await page!.route(sessionRoute, async (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname);
      if (
        route.request().method() !== "GET" ||
        !path.endsWith(`/api/v1/sessions/${ref}`)
      ) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      if (body.ref === ref) {
        body.origin = "telegram";
        body.readOnly = true;
      }
      await route.fulfill({ response, json: body });
    });

    try {
      await page!.goto(`${BASE_URL}/sessions/${refPath}`);
      const note = page!.locator(".composer-readonly");
      await note.waitFor({ timeout: 15_000 });

      expect(await page!.locator(".chat-composer").count()).toBe(0);
      expect(await page!.locator(".chat-composer textarea").count()).toBe(0);
      expect(await note.innerText()).toContain("Read-only");
      expect(await note.innerText()).toContain("Telegram");
      expect(await note.innerText()).toContain("Reply there to continue");
    } finally {
      await page!.unroute(sessionsRoute);
      await page!.unroute(sessionRoute);
    }
  });
});

describe("streaming markdown", () => {
  it("renders markdown while a message is still open", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_streaming_markdown",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: undefined,
        streaming: true,
        parts: [
          {
            type: "text",
            text: "streaming markdown test\n\n**Bold** and `code`\n\n## Heading",
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const message = page!
        .locator(".chat-message.assistant")
        .filter({ hasText: "streaming markdown test" })
        .last();
      const strong = message.locator("strong", { hasText: "Bold" });
      await strong.waitFor({ timeout: 10_000 });

      expect(await message.locator(".message-streaming-text").count()).toBe(0);
      expect(await message.locator("p code").innerText()).toBe("code");
      expect(await message.locator("h3").innerText()).toBe("Heading");
      expect(await message.locator(".streaming-label").count()).toBe(1);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("relay wrapper rendering", () => {
  it("keeps a paired relay reply in one output block", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_relay",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "text",
            text: `Committed. Replying.\n\n<oktoso-relay-reply id="hnd_test">\nFirst line.\n\nScope:\n- a.ts\n- b.ts\n\n</oktoso-relay-reply>\n\nFor your records: done.`,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const message = page!
        .locator(".chat-message")
        .filter({ hasText: "For your records" })
        .last();
      const output = message.locator(".output-block");
      await output.waitFor({ timeout: 15_000 });

      expect(await message.locator(".output-block").count()).toBe(1);
      expect(await output.locator(".output-label").textContent()).toBe(
        "Relay reply",
      );
      const text = await output.locator("pre").innerText();
      expect(text).toContain("<oktoso-relay-reply");
      expect(text).toContain("- a.ts");
      expect(text).toContain("</oktoso-relay-reply>");
      expect(text).not.toContain("For your records: done.");
      expect(await message.innerText()).toContain("For your records: done.");
      expect(await message.locator("li").count()).toBe(0);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("json message rendering", () => {
  it("renders a whole-message JSON document as a highlighted code block", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_json",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "text",
            text: '{"service":"collector","checks":[{"name":"disk","status":"ok"}],"ok":true}',
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const message = page!
        .locator(".chat-message")
        .filter({ hasText: "collector" })
        .last();
      const block = message.locator(".code-block");
      await block.waitFor({ timeout: 15_000 });

      expect(await block.locator(".code-block-lang").textContent()).toBe("json");
      expect(await block.locator("pre").innerText()).toContain(
        '"service": "collector"',
      );
      expect(await block.locator("pre").innerText()).toContain("\n");
      expect(await block.locator(".code-block-copy").textContent()).toBe(
        "Copy raw",
      );
      await expect
        .poll(() => block.locator(".tok-s").count(), { timeout: 20_000 })
        .toBeGreaterThan(0);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("large payload rendering", () => {
  it("stubs a code payload above the inline budget and opens the reader", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_large_code",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "text",
            text: `Here is the generated file:\n\n\`\`\`ts\n${"const value = 1;\n".repeat(
              5000,
            )}\`\`\``,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const stub = page!.locator(".payload-stub").first();
      await stub.waitFor({ timeout: 15_000 });

      expect(await stub.locator(".payload-stub-kind").textContent()).toBe(
        "TypeScript",
      );
      expect(await page!.locator(".chat-message .code-block").count()).toBe(0);
      await stub.getByRole("button", { name: "Open" }).click();
      const reader = page!.locator("dialog.payload-reader");
      await reader.waitFor({ timeout: 10_000 });
      expect(await reader.locator("pre").innerText()).toContain(
        "const value = 1;",
      );
      await reader.getByRole("button", { name: "Close reader" }).click();
      await reader.waitFor({ state: "detached", timeout: 5_000 });

      // Reopen and close with Back: the chat underneath stays in place.
      await stub.getByRole("button", { name: "Open" }).click();
      const reopened = page!.locator("dialog.payload-reader");
      await reopened.waitFor({ timeout: 10_000 });
      const chatUrl = page!.url();
      await page!.goBack();
      await reopened.waitFor({ state: "detached", timeout: 5_000 });
      expect(page!.url()).toBe(chatUrl);
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 5_000 });
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("stubs a base64 run without rendering it", async () => {
    const now = Date.now();
    const blob = "A".repeat(6_000);
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_base64",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "text",
            text: `The tool returned ${blob} as a blob.`,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });

    try {
      await openSession("Fix auth race in gateway");
      const message = page!
        .locator(".chat-message")
        .filter({ hasText: "The tool returned" })
        .last();
      const stub = message.locator(".payload-stub");
      await stub.waitFor({ timeout: 15_000 });

      expect(await stub.locator(".payload-stub-kind").textContent()).toBe(
        "Base64 data",
      );
      expect(await message.innerText()).not.toContain(blob.slice(0, 100));
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("inbox new session", () => {
  it("opens the inline panel from the mobile inbox", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await page!
      .locator(".bottom-nav")
      .getByRole("button", { name: "Inbox" })
      .click();
    const toolbar = page!.locator(".inbox-toolbar");
    await toolbar.waitFor({ timeout: 15_000 });
    await toolbar.getByRole("button", { name: "New session" }).click();
    await page!
      .getByRole("heading", { name: "New session" })
      .waitFor({ timeout: 15_000 });
    expect(await page!.locator(".new-session-panel").count()).toBe(1);
    expect(
      await page!.evaluate(() => `${location.pathname}${location.search}`),
    ).toBe("/sessions?new=1");
  });
});

describe("inline markdown media", () => {
  it("caps a Markdown video to the message column", async () => {
    await page!.setViewportSize({ width: 320, height: 720 });
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_markdown_video",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: Date.now(),
        parts: [
          {
            type: "text",
            text: 'Inline clip:\n\n<video controls src="clips/race.mp4"></video>',
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });
    try {
      await openSession("Fix auth race in gateway");
      const video = page!.locator(".message-markdown video").last();
      await video.waitFor({ timeout: 15_000 });
      const metrics = await video.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          display: style.display,
          maxWidth: style.maxWidth,
          width: element.getBoundingClientRect().width,
        };
      });
      const panelWidth = await page!
        .locator(".chat-panel")
        .evaluate((element) => element.getBoundingClientRect().width);
      expect(metrics.display).toBe("block");
      expect(metrics.maxWidth).toBe("720px");
      expect(metrics.width).toBeLessThanOrEqual(panelWidth);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("opens previewable session-file links in the preview sheet instead of downloading", async () => {
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_markdown_file_link",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: Date.now(),
        parts: [
          {
            type: "text",
            text: "See the [rendered report](reports/report.html) and the [plan](notes/plan.md).",
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });
    let downloads = 0;
    const onDownload = () => {
      downloads += 1;
    };
    page!.on("download", onDownload);
    try {
      await openSession("Fix auth race in gateway");
      const reportLink = page!
        .locator('a[data-session-path="reports/report.html"]')
        .last();
      await reportLink.waitFor({ timeout: 15_000 });
      expect(await reportLink.getAttribute("href")).toBe(
        "/file?session=desktop-opencode%3Ases_auth&path=reports%2Freport.html",
      );
      await reportLink.click();
      const sheet = page!.locator(".file-preview");
      await sheet.waitFor({ timeout: 10_000 });
      expect(await sheet.locator(".file-preview-title").innerText()).toBe(
        "report.html",
      );
      const frame = sheet.locator("iframe.file-preview-frame");
      await frame.waitFor({ timeout: 10_000 });
      expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
      await expect
        .poll(() => frame.getAttribute("src"))
        .toMatch(/^\/preview\/[0-9a-f-]+\/report\.html$/);
      expect(downloads).toBe(0);
      await page!.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });

      await page!
        .locator('a[data-session-path="notes/plan.md"]')
        .last()
        .click();
      await sheet.waitFor({ timeout: 10_000 });
      expect(await sheet.locator(".file-preview-title").innerText()).toBe(
        "plan.md",
      );
      await expect
        .poll(() =>
          sheet
            .locator(".file-preview-body")
            .getByRole("heading", { name: "Plan" })
            .count(),
        )
        .toBe(1);
      expect(downloads).toBe(0);
      await page!.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });
    } finally {
      page!.off("download", onDownload);
      await page!.unroute(messagesRoute);
    }
  });

  it("resolves short file mentions and offers a picker for ambiguous names", async () => {
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_short_file_mentions",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: Date.now(),
        parts: [
          {
            type: "text",
            text: "Open `plan.md`, `status.ts`, and `common.ts`.\n\n![chart](chart.png)",
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });
    try {
      await openSession("Fix auth race in gateway");
      await expect
        .poll(() =>
          page!.locator('img[alt="chart"]').getAttribute("src"),
        )
        .toMatch(/^blob:/);
      const planMention = page!
        .locator('.file-mention[data-file-path="plan.md"]')
        .last();
      await planMention.waitFor({ timeout: 15_000 });
      expect(await planMention.evaluate((element) => element.tagName)).toBe("A");
      expect(await planMention.getAttribute("href")).toBe(
        "/file?session=desktop-opencode%3Ases_auth&path=plan.md",
      );
      await planMention.click();
      const sheet = page!.locator(".file-preview");
      await sheet.waitFor({ timeout: 10_000 });
      expect(await sheet.locator(".file-preview-title").innerText()).toBe(
        "plan.md",
      );
      await expect
        .poll(() =>
          sheet
            .locator(".file-preview-body")
            .getByRole("heading", { name: "Plan" })
            .count(),
        )
        .toBe(1);
      await page!.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });

      const statusMention = page!
        .locator('.file-mention[data-file-path="status.ts"]')
        .last();
      await statusMention.waitFor({ timeout: 15_000 });
      expect(await statusMention.getAttribute("href")).toBe(
        "/file?session=desktop-opencode%3Ases_auth&path=status.ts",
      );
      await page!.setViewportSize({ width: 390, height: 844 });
      await statusMention.click();
      await sheet.waitFor({ timeout: 10_000 });
      await expect
        .poll(() => sheet.locator(".file-preview-title").innerText())
        .toBe("Which file?");
      const options = sheet.locator(".file-match-option");
      await expect.poll(() => options.count()).toBe(2);
      expect(await options.nth(0).evaluate((element) => element.tagName)).toBe(
        "A",
      );
      expect(await options.nth(0).getAttribute("href")).toBe(
        "/file?session=desktop-opencode%3Ases_auth&path=src%2Fstatus.ts",
      );
      expect(await options.nth(1).getAttribute("href")).toBe(
        "/file?session=desktop-opencode%3Ases_auth&path=tests%2Fstatus.ts",
      );
      expect(
        await page!.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(1);
      expect((await options.nth(0).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
        44,
      );
      expect(
        await options.nth(0).locator(".file-match-name").innerText(),
      ).toBe("status.ts");
      expect(
        await options.nth(0).locator(".file-match-dir").innerText(),
      ).toBe("src");
      expect(
        await options.nth(1).locator(".file-match-dir").innerText(),
      ).toBe("tests");
      await options.nth(1).click();
      await expect
        .poll(() => sheet.locator(".file-preview-title").innerText())
        .toBe("status.ts");
      expect(await sheet.locator(".file-preview-path").innerText()).toBe(
        "tests/status.ts",
      );
      await expect
        .poll(() => sheet.locator(".file-preview-body").innerText())
        .toContain("tests");
      await page!.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });

      const commonMention = page!
        .locator('.file-mention[data-file-path="common.ts"]')
        .last();
      await commonMention.click();
      await expect
        .poll(() => sheet.locator(".file-preview-title").innerText())
        .toBe("Which file?");
      await expect
        .poll(() => sheet.locator(".file-match-option").count())
        .toBe(10);
      const filter = sheet.locator(".file-match-filter");
      await filter.waitFor({ timeout: 5_000 });
      await filter.fill("m9/");
      await expect
        .poll(() => sheet.locator(".file-match-option").count())
        .toBe(1);
      expect(await sheet.locator(".file-match-dir").first().innerText()).toBe(
        "m9",
      );
      await sheet.locator(".file-match-option").first().click();
      await expect
        .poll(() => sheet.locator(".file-preview-title").innerText())
        .toBe("common.ts");
      expect(await sheet.locator(".file-preview-path").innerText()).toBe(
        "m9/common.ts",
      );
      await expect
        .poll(() => sheet.locator(".file-preview-body").innerText())
        .toContain("m9");
      await page!.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });

      // A deep link (middle-click, Ctrl/Alt-click, or context menu) opens the
      // shell-free resolver page; an unresolved mention shows the picker there,
      // and choosing a candidate redirects the tab to the resolved file's
      // fresh /preview preview-ticket URL.
      await page!.goto(
        `${BASE_URL}/file?session=desktop-opencode%3Ases_auth&path=status.ts`,
      );
      const standalone = page!.locator(".file-view");
      await standalone.waitFor({ timeout: 10_000 });
      await expect
        .poll(() => standalone.locator(".file-preview-title").innerText())
        .toBe("Which file?");
      expect(await page!.locator(".app-shell, .rail, .topbar, .chat-shell").count()).toBe(0);
      expect(await standalone.locator("h1").count()).toBe(1);
      expect(
        await page!.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(1);
      const deepOptions = standalone.locator(".file-match-option");
      await expect.poll(() => deepOptions.count()).toBe(2);
      const deepCandidateHref = await deepOptions.first().getAttribute("href");
      expect(deepCandidateHref).toBe(
        "/file?session=desktop-opencode%3Ases_auth&path=src%2Fstatus.ts",
      );
      await deepOptions.first().click();
      await page!.waitForURL(/\/preview\/[0-9a-f-]+\/status\.ts$/);
      expect(await page!.locator(".file-view").count()).toBe(0);
      expect(await page!.locator("body").innerText()).toContain(
        "export const status = 'src'",
      );
      await page!.goto(`${BASE_URL}${deepCandidateHref}`);
      await page!.waitForURL(/\/preview\/[0-9a-f-]+\/status\.ts$/);
      expect(await page!.locator(".app-shell, .rail, .topbar, .chat-shell").count()).toBe(0);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("closes a file preview and its nested viewer one layer per Back", async () => {
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_markdown_image_link",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: Date.now(),
        parts: [
          {
            type: "text",
            text: "Open the [chart](plots/chart.png) before sending.",
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });
    try {
      await openSession("Fix auth race in gateway");
      const chatUrl = page!.url();
      const link = page!
        .locator('a[data-session-path="plots/chart.png"]')
        .last();
      await link.click();
      const sheet = page!.locator(".file-preview");
      await sheet.waitFor({ timeout: 10_000 });
      const image = sheet.locator(".file-preview-image");
      await image.waitFor({ timeout: 10_000 });
      await image.click();
      const viewer = page!.locator(".media-viewer");
      await viewer.waitFor({ timeout: 10_000 });

      await page!.goBack();
      await viewer.waitFor({ state: "detached", timeout: 5_000 });
      expect(page!.url()).toBe(chatUrl);
      await sheet.waitFor({ timeout: 5_000 });
      await expect
        .poll(() =>
          page!.evaluate(() =>
            Boolean(document.activeElement?.classList.contains("file-preview-image")),
          ),
        )
        .toBe(true);

      await page!.goBack();
      await sheet.waitFor({ state: "detached", timeout: 5_000 });
      expect(page!.url()).toBe(chatUrl);
      await expect
        .poll(() =>
          page!.evaluate(() =>
            document.activeElement?.getAttribute("data-session-path"),
          ),
        )
        .toBe("plots/chart.png");
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("session search", () => {
  it("finds a provider archive session that is not in the recent list", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await page.getByRole("button", { name: "Search" }).click();
    const input = page.locator("#session-search");
    await input.waitFor({ timeout: 15_000 });
    await input.fill("Quarterly archive");

    const result = page.getByRole("button", {
      name: /Quarterly archive review/,
    });
    await result.waitFor({ timeout: 15_000 });
    expect(await result.textContent()).toContain("Quarterly archive review");
  });
});

describe("missing workspace", () => {
  it("keeps the transcript readable and recovers through Move session", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    try {
      await page.getByRole("button", { name: "Search" }).click();
      const input = page.locator("#session-search");
      await input.waitFor({ timeout: 15_000 });
      await input.fill("Recover a removed");
      await page
        .getByRole("button", { name: /Recover a removed checkout/ })
        .click();

      const textarea = page.locator(".chat-composer textarea");
      await textarea.waitFor({ timeout: 15_000 });
      const banner = page.locator(".workspace-banner");
      await banner.waitFor({ timeout: 15_000 });
      expect(await banner.textContent()).toContain("Workspace unavailable");
      expect(await textarea.getAttribute("readonly")).toBe("");
      expect(
        await page.getByRole("button", { name: "Move the session to send" }).isDisabled(),
      ).toBe(true);

      await banner.getByRole("button", { name: "Archive", exact: true }).click();
      const archiveDialog = page.locator(".archive-session-dialog");
      await archiveDialog.waitFor({ timeout: 10_000 });
      expect(await archiveDialog.textContent()).toContain("Archive session");
      const workspaceUrl = page.url();
      await page.goBack();
      await archiveDialog.waitFor({ state: "hidden", timeout: 5_000 });
      expect(page.url()).toBe(workspaceUrl);
      expect(await banner.textContent()).toContain("Workspace unavailable");

      await banner.getByRole("button", { name: "Archive", exact: true }).click();
      await archiveDialog.waitFor({ timeout: 10_000 });
      await archiveDialog
        .getByRole("button", { name: "Archive session" })
        .click();
      const archivedBanner = page.locator(".workspace-banner.archived");
      await archivedBanner.waitFor({ timeout: 15_000 });
      expect(await archivedBanner.textContent()).toContain("Workspace archived");
      expect(await textarea.getAttribute("readonly")).toBe("");
      await page
        .locator(".session-archived-tag")
        .first()
        .waitFor({ timeout: 5_000 });

      await archivedBanner
        .getByRole("button", { name: "Unarchive", exact: true })
        .click();
      await page
        .locator(".workspace-banner:not(.archived)")
        .waitFor({ timeout: 15_000 });
      expect(await banner.textContent()).toContain("Workspace unavailable");

      await banner.getByRole("button", { name: "Archive", exact: true }).click();
      await archiveDialog.waitFor({ timeout: 10_000 });
      await archiveDialog
        .getByRole("button", { name: "Archive session" })
        .click();
      await archivedBanner.waitFor({ timeout: 15_000 });

      await archivedBanner
        .getByRole("button", { name: "Restore workspace" })
        .click();
      const dialog = page.locator(
        "dialog[aria-labelledby='move-session-title']",
      );
      await dialog.waitFor({ timeout: 10_000 });
      // The workspace destinations can land a beat after the session opens.
      await page.waitForFunction(
        () => {
          const input = document.querySelector("#move-session-directory");
          return input instanceof HTMLInputElement && input.value.length > 0;
        },
        undefined,
        { timeout: 10_000 },
      );
      expect(
        await dialog.locator(".move-session-recommendation").isVisible(),
      ).toBe(true);
      expect(await dialog.locator("#move-session-directory").inputValue()).toBe(
        "/home/me/oktoso",
      );

      await dialog.getByRole("button", { name: "Move session" }).click();
      await banner.waitFor({ state: "hidden", timeout: 15_000 });
      expect(await textarea.getAttribute("readonly")).toBeNull();
    } finally {
      if (providers[0]) {
        await fetch(`${providers[0].url}/api/session/ses_workspace_missing/move`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            directory: "/home/me/worktrees/removed",
          }),
        }).catch(() => undefined);
      }
      await page.request
        .delete(
          `${BASE_URL}/api/v1/sessions/${encodeURIComponent("desktop-opencode:ses_workspace_missing")}/archive`,
          { headers: { Authorization: `Bearer ${TOKEN}` } },
        )
        .catch(() => undefined);
    }
  });

  it("keeps the missing state usable on desktop, mobile, and in light mode", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await page.getByRole("button", { name: "Search" }).click();
    const input = page.locator("#session-search");
    await input.waitFor({ timeout: 15_000 });
    await input.fill("Recover a removed");
    await page
      .getByRole("button", { name: /Recover a removed checkout/ })
      .click();
    const banner = page.locator(".workspace-banner");
    await banner.waitFor({ timeout: 15_000 });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: /^Inspector/ }).click();
    await page.locator("#session-inspector").waitFor();
    await page.locator("#session-details").waitFor();
    expect(
      await page
        .locator("#session-details .workspace-missing-badge")
        .isVisible(),
    ).toBe(true);
    await page
      .locator("#session-inspector")
      .getByRole("button", { name: "Close inspector" })
      .click();

    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    const action = await page.locator(".workspace-banner-action").boundingBox();
    expect(action?.height ?? 0).toBeGreaterThanOrEqual(44);

    await page.locator(".workspace-banner-action").click();
    const dialog = page.locator(
      "dialog[aria-labelledby='move-session-title']",
    );
    await dialog.waitFor({ timeout: 10_000 });
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox?.width ?? 0).toBeLessThanOrEqual(390);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    const moveUrl = page.url();
    await page.goBack();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
    expect(page.url()).toBe(moveUrl);

    await page.setViewportSize({ width: 320, height: 700 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    expect(
      (await page.locator(".workspace-banner-action").boundingBox())?.height ??
        0,
    ).toBeGreaterThanOrEqual(44);
    await page.locator(".workspace-banner-action").click();
    await dialog.waitFor({ timeout: 10_000 });
    expect((await dialog.boundingBox())?.width ?? 0).toBeLessThanOrEqual(320);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await page.setViewportSize({ width: 1024, height: 800 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await page
      .getByRole("button", { name: "Switch to light theme" })
      .click();
    expect(
      await page.evaluate(() => document.documentElement.dataset.theme),
    ).toBe("light");
    await banner.waitFor();

    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 700],
    ] as const) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBe(0);
      expect(await banner.isVisible()).toBe(true);
      if (width === 390) {
      }
    }
  });
});

describe("new session from details", () => {
  it("creates a fresh chat prefilled from the open session", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await openSession("Fix auth race in gateway");
    await ensureInspector("details");
    const details = page.locator("#session-details");
    await details.waitFor({ timeout: 10_000 });
    expect(
      await details.getByRole("button", { name: "Move session" }).count(),
    ).toBe(1);
    expect(
      await details.getByRole("button", { name: "New session" }).count(),
    ).toBe(1);
    await details.getByRole("button", { name: "New session" }).click();

    const dialog = page.locator('dialog[aria-label="New session"]');
    await dialog.waitFor({ timeout: 10_000 });
    await expect
      .poll(() => dialog.getByLabel("Agent").inputValue(), { timeout: 10_000 })
      .toBe("build");
    expect(await dialog.getByLabel("Model").inputValue()).not.toBe("");
    expect(await dialog.textContent()).toContain("Starting from");
    expect(await dialog.getByLabel("Provider").inputValue()).toBe(
      "desktop-opencode",
    );
    expect(await dialog.getByLabel("Project directory").inputValue()).toBe(
      "/home/me/oktoso",
    );
    expect(await dialog.getByLabel("Title").inputValue()).toBe("");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      "new-session-title-input",
    );

    await dialog.getByLabel("Title").fill("Parallel auth review");
    await dialog.getByRole("button", { name: "Create session" }).click();
    await page
      .locator(".topbar-title")
      .filter({ hasText: "Parallel auth review" })
      .waitFor({ timeout: 15_000 });
  });
});

describe("navigation history", () => {
  function currentPath(): string {
    if (!page) throw new Error("The E2E page is not ready");
    const url = new URL(page.url());
    return `${url.pathname}${url.search}`;
  }

  it("moves between the sessions list and a chat with browser back and forward", async () => {
    await openSession("Fix auth race in gateway");
    const chatPath = currentPath();
    expect(chatPath).toMatch(/^\/sessions\//);

    await page!.goBack();
    await page!.getByRole("button", { name: "New session" }).waitFor();
    expect(currentPath()).toBe("/sessions");

    await page!.goForward();
    await page!.locator(".chat-composer textarea").waitFor();
    expect(currentPath()).toBe(chatPath);
  });

  it("closes and reopens the mobile details sheet with history", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await openSession("Fix auth race in gateway");

    await page!.getByRole("button", { name: /^Inspector/ }).click();
    await page!.locator("#session-details").waitFor();
    expect(currentPath()).toContain("inspector=details");

    await page!.goBack();
    await page!.locator("#session-details").waitFor({ state: "hidden" });
    await page!.locator(".chat-composer textarea").waitFor();
    expect(currentPath()).not.toContain("inspector=details");

    await page!.goForward();
    await page!.locator("#session-details").waitFor();
    expect(currentPath()).toContain("inspector=details");
  });

  it("renames a session from the details panel", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    await openSession("Fix auth race in gateway");
    await page!.locator("#session-details").waitFor();
    try {
      await page!.getByRole("button", { name: "Rename" }).click();
      const input = page!.locator("#session-rename-input");
      await input.fill("Renamed from e2e");
      await page!.getByRole("button", { name: "Save", exact: true }).focus();
      await page!.keyboard.press("Escape");
      await page!.locator("#session-details").waitFor({ state: "visible" });
      await page!.getByRole("button", { name: "Rename" }).waitFor();
      await page!.getByRole("button", { name: "Rename" }).click();
      await page!.locator("#session-rename-input").fill("Renamed from e2e");
      await page!.getByRole("button", { name: "Save", exact: true }).click();
      await page!.waitForFunction(
        () =>
          document.querySelector(".topbar-title")?.textContent ===
          "Renamed from e2e",
        undefined,
        { timeout: 15_000 },
      );
      expect(
        await page!.locator(".session-rename-row strong").textContent(),
      ).toBe("Renamed from e2e");
    } finally {
      const token = await page!.evaluate(() =>
        sessionStorage.getItem("oktoso-token"),
      );
      await page!.request.patch(
        `${BASE_URL}/api/v1/sessions/${encodeURIComponent("desktop-opencode:ses_auth")}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          data: { title: "Fix auth race in gateway" },
        },
      );
    }
  });

  it("renames a session whose provider omitted the title", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    const ref = "desktop-opencode:ses_auth";
    let renamedTitle: string | undefined;
    const sessionRoute = /\/api\/v1\/sessions\/[^/]+$/;
    const base = {
      ref,
      providerID: "desktop-opencode",
      nativeID: "ses_auth",
      status: "idle",
      unread: false,
      updatedAt: 1_792_970_180_000,
      createdAt: 1_792_970_000_000,
    };
    await page!.route(sessionRoute, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const refFromPath = decodeURIComponent(
        url.pathname.split("/").at(-1) ?? "",
      );
      if (refFromPath !== ref) {
        await route.fallback();
        return;
      }
      if (request.method() === "PATCH") {
        const body = request.postDataJSON() as { title?: string };
        renamedTitle = body.title;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ...base,
            ...(renamedTitle ? { title: renamedTitle } : {}),
          }),
        });
        return;
      }
      if (request.method() !== "GET") {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...base,
          ...(renamedTitle ? { title: renamedTitle } : {}),
        }),
      });
    });

    await openSession("Fix auth race in gateway");
    await page!.locator("#session-details").waitFor();
    await page!.locator(".session-rename-row strong").waitFor();
    expect(
      await page!.locator(".session-rename-row strong").textContent(),
    ).toBe("Untitled session");

    await page!.getByRole("button", { name: "Rename", exact: true }).click();
    const input = page!.locator("#session-rename-input");
    await input.waitFor();
    expect(await input.inputValue()).toBe("");
    const save = page!.getByRole("button", { name: "Save", exact: true });
    expect(await save.isDisabled()).toBe(true);

    await input.fill("Recovered title");
    expect(await save.isEnabled()).toBe(true);
    await save.click();
    await page!.waitForFunction(
      () =>
        document.querySelector(".topbar-title")?.textContent ===
        "Recovered title",
      undefined,
      { timeout: 15_000 },
    );
    expect(
      await page!.locator(".session-rename-row strong").textContent(),
    ).toBe("Recovered title");

    await page!.unroute(sessionRoute);
  });

  it("copies the reference beside the value and moves the session", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    await openSession("Fix auth race in gateway");
    await page!.locator("#session-details").waitFor();

    expect(
      await page!.getByRole("button", { name: "Copy reference" }).count(),
    ).toBe(0);
    await page!
      .getByRole("button", { name: "Copy session reference" })
      .click();
    await page!
      .getByRole("button", { name: "Session reference copied" })
      .waitFor({ timeout: 2_000 });

    const alignment = await page!.evaluate(() => {
      const row = [...document.querySelectorAll(".inspector-details .detail")].find(
        (item) => item.querySelector("span")?.textContent === "Directory",
      );
      const value = row?.querySelector("strong");
      // Move and New session share the row; the last action owns the right edge.
      const action = [...(row?.querySelectorAll(".detail-move") ?? [])].at(-1);
      const rowRect = row?.getBoundingClientRect();
      const valueRect = value?.getBoundingClientRect();
      const actionRect = action?.getBoundingClientRect();
      const links = document.querySelector(".details-links");
      const linkButtons = [...(links?.querySelectorAll("button") ?? [])];
      const linksRect = links?.getBoundingClientRect();
      const lastLinkRect = linkButtons.at(-1)?.getBoundingClientRect();
      return {
        rowRight: rowRect ? Math.round(rowRect.right) : -1,
        actionRight: actionRect ? Math.round(actionRect.right) : -2,
        actionBelow: Boolean(
          valueRect && actionRect && actionRect.top >= valueRect.bottom,
        ),
        linksRight: linksRect ? Math.round(linksRect.right) : -3,
        lastLinkRight: lastLinkRect ? Math.round(lastLinkRect.right) : -4,
      };
    });
    expect(alignment.actionRight).toBe(alignment.rowRight);
    expect(alignment.actionBelow).toBe(true);
    expect(alignment.lastLinkRight).toBe(alignment.linksRight);

    const target = "/home/me/oktoso-api";
    try {
      await page!.getByRole("button", { name: "Move session" }).click();
      const input = page!.locator("#session-move-input");
      await input.waitFor({ timeout: 2_000 });
      await input.fill(target);
      await page!
        .getByRole("button", { name: "Move", exact: true })
        .click();
      await page!.waitForFunction(
        (expected) => {
          const rows = [...document.querySelectorAll(".inspector-details .detail")];
          const row = rows.find(
            (item) => item.querySelector("span")?.textContent === "Directory",
          );
          return row?.querySelector("strong")?.textContent === expected;
        },
        target,
        { timeout: 15_000 },
      );
      expect(await page!.locator(".chat-details-notice").textContent()).toContain(
        "Session moved.",
      );
    } finally {
      const token = await page!.evaluate(() =>
        sessionStorage.getItem("oktoso-token"),
      );
      await page!.request.post(
        `${BASE_URL}/api/v1/sessions/${encodeURIComponent("desktop-opencode:ses_auth")}/move`,
        {
          headers: { Authorization: `Bearer ${token}` },
          data: { directory: "/home/me/oktoso" },
        },
      );
    }
  });

  it("closes the desktop details column with Escape and restores focus", async () => {
    await page!.setViewportSize({ width: 1440, height: 900 });
    await openSession("Fix auth race in gateway");
    // Above 1320px the Inspector opens automatically with the session.
    const inspector = page!.locator("#session-inspector");
    const toggle = page!.getByRole("button", { name: /^Inspector/ });
    await page!.locator("#session-details").waitFor();
    await toggle.click();
    await inspector.waitFor({ state: "hidden" });
    await toggle.click();
    await inspector.waitFor();
    await page!.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    expect(
      await page!.evaluate(() =>
        document.activeElement?.classList.contains("topbar-inspector"),
      ),
    ).toBe(true);
  });

  it("opens and closes the new-session panel with history", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await page.getByRole("button", { name: "Sessions" }).click();
    await page.getByRole("button", { name: "New session" }).click();
    await page.getByRole("heading", { name: "New session" }).waitFor();
    expect(currentPath()).toBe("/sessions?new=1");

    await page.goBack();
    await page.getByRole("heading", { name: "New session" }).waitFor({
      state: "hidden",
    });
    expect(currentPath()).toBe("/sessions");

    await page.goForward();
    await page.getByRole("heading", { name: "New session" }).waitFor();
  });

  it("closes the model context sheet on Back without leaving the chat", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await openSession("Fix auth race in gateway");
    const chatPath = currentPath();
    const chip = page!.getByRole("button", { name: /Model and agent/ });
    const sheet = page!.locator("#composer-context-sheet");

    await chip.click();
    await sheet.waitFor({ timeout: 3_000 });
    expect(
      await sheet.evaluate(
        (node) => node instanceof HTMLDialogElement && node.matches(":modal"),
      ),
    ).toBe(true);
    await page!.goBack();
    await sheet.waitFor({ state: "hidden", timeout: 5_000 });
    expect(currentPath()).toBe(chatPath);
    await expect
      .poll(() =>
        page!.evaluate(() =>
          document.activeElement?.classList.contains("composer-context-chip"),
        ),
      )
      .toBe(true);

    // Closing with Done unwinds the sentinel instead of leaving a back trap.
    await chip.click();
    await sheet.waitFor({ timeout: 3_000 });
    await sheet.getByRole("button", { name: "Done" }).click();
    await sheet.waitFor({ state: "hidden", timeout: 5_000 });
    await page!.waitForTimeout(100);
    expect(currentPath()).toBe(chatPath);
    await page!.goBack();
    await page!.getByRole("button", { name: "New session" }).waitFor({
      timeout: 10_000,
    });
  });

  it("updates the search URL without adding a history step per keystroke", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    await page.getByRole("button", { name: "Sessions" }).click();
    // Session rows can contain "search" in their title; match the rail control.
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const input = page.locator("#session-search");
    await input.waitFor();
    await input.fill("auth");

    await page.waitForFunction(() => window.location.search.includes("q=auth"));
    expect(currentPath()).toContain("/search?q=auth");

    await page.goBack();
    await page.getByRole("button", { name: "New session" }).waitFor();
    expect(currentPath()).toBe("/sessions");

    await page.goForward();
    await input.waitFor();
    expect(await input.inputValue()).toBe("auth");
  });

  it("restores a deep link and canonicalizes unknown routes", async () => {
    await openSession("Fix auth race in gateway");
    const chatUrl = page!.url();

    await page!.goto(chatUrl);
    await page!.locator(".chat-composer textarea").waitFor();
    expect(currentPath()).toMatch(/^\/sessions\//);

    await page!.goto(`${BASE_URL}/not-a-route`);
    await page!.getByRole("button", { name: "Sessions" }).waitFor();
    expect(new URL(page!.url()).pathname).toBe("/foundation");
  });
});

describe("responsive history surfaces", () => {
  it("has no horizontal overflow or console errors across widths", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));

    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });

      await page.goto(`${BASE_URL}/inbox`);
      await page.locator(".inbox-tabs").waitFor();
      await expectNoHorizontalOverflow(width, "inbox");

      await page.goto(`${BASE_URL}/sessions`);
      await page.locator(".session-list-item").first().waitFor();
      await expectNoHorizontalOverflow(width, "sessions");

      await page.locator(".session-list-item").first().click();
      await page.locator(".chat-composer textarea").waitFor();
      await expectNoHorizontalOverflow(width, "chat");

      // The chat must span the viewport on mobile, not sit in a grid column
      // sized for the desktop sidebar.
      if (width <= 760) {
        const panelWidth = await page
          .locator(".chat-panel")
          .evaluate((element) => element.getBoundingClientRect().width);
        expect(panelWidth, `chat panel width at ${width}px`).toBeGreaterThan(
          width * 0.8,
        );
      }
    }

    expect(errors).toEqual([]);
  }, 120_000);

  async function expectNoHorizontalOverflow(
    width: number,
    surface: string,
  ): Promise<void> {
    if (!page) throw new Error("The E2E page is not ready");
    const overflow = await page.evaluate(() => ({
      document:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
      body: document.body.scrollWidth > document.body.clientWidth,
    }));
    expect(overflow, `${surface} at ${width}px`).toEqual({
      document: false,
      body: false,
    });
  }
});

describe("voice output", () => {
  it("saves the endpoint and reads an assistant reply aloud", async () => {
    const speech = await startSpeechServer();
    try {
      await page!.addInitScript({
        content:
          "HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };",
      });
      await page!.goto(`${BASE_URL}/settings?section=assistant`);
      await page!
        .getByRole("heading", { name: "Voice output" })
        .waitFor({ timeout: 15_000 });

      const panel = page!.locator("article.panel", {
        has: page!.getByRole("heading", { name: "Voice output" }),
      });
      await panel.getByLabel("Enable read-aloud").check();
      await panel
        .getByLabel("OpenAI-compatible TTS base URL")
        .fill(speech.url);
      await panel.getByLabel("Format").selectOption("wav");
      const summary = panel.getByLabel("Spoken version");
      await expect(summary.inputValue()).resolves.toBe("auto");
      await panel.getByRole("button", { name: "Save voice output" }).click();
      await page!
        .getByText("Voice output saved.")
        .waitFor({ state: "visible" });
      await panel.getByRole("button", { name: "Load speech voices" }).click();
      await page!
        .getByText("Loaded 2 voices.")
        .waitFor({ state: "visible" });
      expect(
        await panel.locator("#speech-voice option").count(),
      ).toBe(2);

      const settingsSpeech = async () => {
        const response = await page!.request.get(
          `${BASE_URL}/api/v1/settings/assistant`,
          { headers: { Authorization: `Bearer ${TOKEN}` } },
        );
        const body = (await response.json()) as {
          data: { speech: { alwaysSummarize: boolean } };
        };
        return body.data.speech.alwaysSummarize;
      };
      await summary.selectOption("always");
      await panel.getByRole("button", { name: "Save voice output" }).click();
      await expect.poll(settingsSpeech).toBe(true);
      await summary.selectOption("auto");
      await panel.getByRole("button", { name: "Save voice output" }).click();
      await expect.poll(settingsSpeech).toBe(false);

      await openSession("Refactor session index");
      await page!
        .locator(".chat-message.assistant")
        .first()
        .waitFor({ timeout: 15_000 });
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();

      const player = page!.locator(".speech-player");
      await player.waitFor({ state: "visible", timeout: 15_000 });
      expect(
        await player.locator(".speech-player-preview").count(),
      ).toBe(0);
      await player.getByRole("button", { name: "Show text" }).click();
      await player
        .locator(".speech-player-preview-text")
        .waitFor({ state: "visible", timeout: 15_000 });
      expect(
        (await player.locator(".speech-player-preview-text").innerText())
          .length,
      ).toBeGreaterThan(0);
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 15_000 });

      // A replay is served from the tab cache, not another TTS request.
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
      await player.waitFor({ state: "detached" });
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();
      await player.waitFor({ state: "visible", timeout: 5_000 });
      await player
        .locator(".speech-player-preview-text")
        .waitFor({ state: "visible", timeout: 5_000 });
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 5_000 });
      expect(speech.calls()).toBe(1);

      // Playback is app-level: opening another session keeps the bar and audio.
      await page!
        .getByRole("button", { name: "Sessions", exact: true })
        .click();
      await page!
        .getByRole("button", { name: /^Fix auth race in gateway(?:,|$)/ })
        .first()
        .click({ timeout: 15_000 });
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 15_000 });
      expect(await player.locator(".speech-player-title").innerText()).toContain(
        "Refactor session index",
      );

      await player.getByRole("button", { name: "Pause read-aloud" }).click();
      await player.getByRole("button", { name: "Resume read-aloud" }).click();
      await player.getByRole("button", { name: "Hide text" }).click();
      expect(
        await player.locator(".speech-player-preview").count(),
      ).toBe(0);
      await player.getByRole("button", { name: "Show text" }).click();
      await player
        .locator(".speech-player-preview-text")
        .waitFor({ state: "visible" });

      const payload = JSON.parse(speech.body()) as {
        input: string;
        response_format: string;
        voice: string;
      };
      expect(payload.input.length).toBeGreaterThan(0);
      expect(payload.response_format).toBe("wav");
      expect(payload.voice).toBe("af_heart");

      await player.getByRole("button", { name: "Stop read-aloud" }).click();
      await player.waitFor({ state: "detached" });
    } finally {
      await speech.server.close();
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ speech: { enabled: false } }),
      }).catch(() => undefined);
    }
  });

  it("lists voices and previews the selected voice", async () => {
    const speech = await startSpeechServer();
    await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: speech.url,
          model: "kokoro",
          voice: "af_heart",
          format: "wav",
          speed: 1,
          timeoutMs: 30_000,
          summarize: false,
          alwaysSummarize: false,
        },
      }),
    });
    try {
      await page!.addInitScript({
        content:
          "HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };",
      });
      await page!.goto(`${BASE_URL}/settings?section=assistant`);
      await page!
        .getByRole("heading", { name: "Voice output" })
        .waitFor({ timeout: 15_000 });

      const panel = page!.locator("article.panel", {
        has: page!.getByRole("heading", { name: "Voice output" }),
      });
      await panel
        .getByRole("button", { name: "Load speech voices" })
        .click();
      await page!
        .getByText("Loaded 2 voices.")
        .waitFor({ state: "visible" });
      expect(
        await panel.locator("#speech-voice option").count(),
      ).toBe(2);
      expect(
        await panel.getByLabel("Voice instruction", { exact: true }).count(),
      ).toBe(0);
      expect(await panel.locator(".voice-option").count()).toBe(0);

      await panel
        .getByRole("button", { name: "Preview the selected voice" })
        .click();
      const stopPreview = panel.getByRole("button", {
        name: "Preview the selected voice",
      });
      await expect
        .poll(() => stopPreview.innerText(), { timeout: 15_000 })
        .toBe("Stop preview");
      expect(speech.calls()).toBe(1);

      for (const theme of ["dark", "light"]) {
        await page!.evaluate((next) => {
          document.documentElement.dataset.theme = next;
        }, theme);
        for (const width of [1440, 1024, 390, 320]) {
          await page!.setViewportSize({ width, height: 900 });
          await page!.waitForTimeout(50);
          expect(
            await page!.evaluate(
              () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
            ),
          ).toBeLessThanOrEqual(0);
          expect(
            await stopPreview.evaluate(
              (element) =>
                element.getBoundingClientRect().right <=
                document.documentElement.clientWidth,
            ),
          ).toBe(true);
        }
      }
      await page!.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
      });
      await page!.setViewportSize({ width: 1280, height: 800 });
      await stopPreview.click();
      await expect.poll(() => stopPreview.innerText()).toBe("Preview voice");
    } finally {
      await speech.server.close();
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ speech: { enabled: false } }),
      }).catch(() => undefined);
    }
  });

  it("shows instruction and gendered voice metadata only for capable engines", async () => {
    const speech = await startSpeechServer({
      delayMs: 800,
      voices: [
        { id: "Vivian", name: "Vivian", gender: "female" },
        { id: "Aiden", name: "Aiden", gender: "male" },
      ],
    });
    const saved = await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: speech.url,
          model: "qwen3-tts",
          voice: "Vivian",
          format: "wav",
          speed: 1,
          timeoutMs: 30_000,
          summarize: false,
          alwaysSummarize: false,
        },
      }),
    });
    expect(saved.status).toBe(200);
    try {
      await page!.addInitScript({
        content: `
          HTMLMediaElement.prototype.play = function () {
            return Promise.resolve();
          };
          const state = { starts: 0 };
          window.__loadingCueStarts = state;
          class FakeAudioContext {
            state = "running";
            currentTime = 0;
            destination = {};
            createOscillator() {
              return {
                type: "sine",
                frequency: { setValueAtTime() {} },
                connect() { return this; },
                start() { state.starts += 1; },
                stop() {},
              };
            }
            createGain() {
              return {
                gain: {
                  setValueAtTime() {},
                  exponentialRampToValueAtTime() {},
                },
                connect() { return this; },
              };
            }
            resume() { return Promise.resolve(); }
          }
          window.AudioContext = FakeAudioContext;
        `,
      });
      await page!.goto(`${BASE_URL}/settings?section=assistant`);
      await page!
        .getByRole("heading", { name: "Voice output" })
        .waitFor({ timeout: 15_000 });
      const panel = page!.locator("article.panel", {
        has: page!.getByRole("heading", { name: "Voice output" }),
      });
      const instruction = panel.getByLabel("Voice instruction", {
        exact: true,
      });
      await instruction.waitFor({ state: "visible", timeout: 10_000 });
      expect(await panel.locator("#speech-provider").count()).toBe(0);
      expect(await panel.locator("#speech-zh-voice").count()).toBe(0);
      expect(await panel.locator("#speech-ja-voice").count()).toBe(0);
      const previewText = panel.getByLabel("Preview text", { exact: true });
      expect(await previewText.inputValue()).toBe(
        "The release passed 12 checks. 请运行 npm install 命令，然后重启 API 服务，可以吗？",
      );
      await panel
        .getByRole("button", { name: "Load speech voices" })
        .click();
      await page!
        .getByText("Loaded 2 voices.")
        .waitFor({ state: "visible" });
      expect(await panel.locator(".voice-option").count()).toBe(0);
      const voiceSelect = panel.locator("#speech-voice");
      const labels = await voiceSelect.locator("option").allTextContents();
      expect(labels).toHaveLength(2);
      expect(labels[0]!.toLowerCase()).toContain("female");
      expect(labels[1]!.toLowerCase()).toContain("male");
      await voiceSelect.selectOption("Aiden");
      await expect.poll(() => voiceSelect.inputValue()).toBe("Aiden");
      await instruction.fill(
        "Speak like a calm airport terminal announcer.",
      );
      await panel.getByRole("button", { name: "Save voice output" }).click();
      await page!.getByText("Voice output saved.").waitFor({ state: "visible" });
      const response = await page!.request.get(
        `${BASE_URL}/api/v1/settings/assistant`,
        { headers: { Authorization: `Bearer ${TOKEN}` } },
      );
      const body = (await response.json()) as {
        data: {
          speech: {
            instruct: string;
            capabilities: {
              voiceInstruct: boolean;
              voiceGender: boolean;
            };
          };
        };
      };
      expect(body.data.speech.instruct).toBe(
        "Speak like a calm airport terminal announcer.",
      );
      expect(body.data.speech.capabilities).toMatchObject({
        voiceInstruct: true,
        voiceGender: true,
      });

      // Editing the instruction and pressing Preview saves and auditions the
      // new text in the same click, while the loading pulse covers synthesis.
      await instruction.fill(
        "Speak like a calm airport announcer with a formal, even tone.",
      );
      await previewText.fill(
        "Custom preview: 你好，检查 42 项测试。",
      );
      const previewButton = panel.getByRole("button", {
        name: "Preview the selected voice",
      });
      await previewButton.click();
      await expect
        .poll(
          () =>
            page!.evaluate(
              () =>
                (
                  window as unknown as {
                    __loadingCueStarts?: { starts: number };
                  }
                ).__loadingCueStarts?.starts ?? 0,
            ),
          { timeout: 2_500 },
        )
        .toBeGreaterThan(0);
      await expect
        .poll(() => previewButton.innerText(), { timeout: 10_000 })
        .toBe("Stop preview");
      const previewPayload = JSON.parse(speech.body()) as {
        input: string;
        instruct: string;
      };
      expect(previewPayload.input).toBe(
        "Custom preview: 你好，检查 42 项测试。",
      );
      expect(previewPayload.instruct).toBe(
        "Speak like a calm airport announcer with a formal, even tone.",
      );
      await previewButton.click();
      await expect
        .poll(() => previewButton.innerText())
        .toBe("Preview voice");
      await panel.getByRole("button", { name: "Reset preview text" }).click();
      expect(await previewText.inputValue()).toBe(
        "The release passed 12 checks. 请运行 npm install 命令，然后重启 API 服务，可以吗？",
      );
      await panel
        .getByRole("button", { name: "Reset voice instruction" })
        .click();
      expect(await instruction.inputValue()).toBe("");
    } finally {
      await speech.server.close();
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ speech: { enabled: false } }),
      }).catch(() => undefined);
    }
  });

  it("lets Kokoro choose per-language voices from select menus", async () => {
    const speech = await startSpeechServer({
      voices: [
        { id: "af_heart", gender: "female" },
        { id: "zf_xiaoxiao", gender: "female" },
        { id: "zf_xiaoyi", gender: "female" },
        { id: "jf_nezumi", gender: "female" },
      ],
    });
    const saved = await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: speech.url,
          model: "kokoro",
          voice: "af_heart",
          format: "mp3",
          speed: 1,
          timeoutMs: 30_000,
          summarize: false,
          alwaysSummarize: false,
        },
      }),
    });
    expect(saved.status).toBe(200);
    try {
      await page!.goto(`${BASE_URL}/settings?section=assistant`);
      await page!
        .getByRole("heading", { name: "Voice output" })
        .waitFor({ timeout: 15_000 });
      const panel = page!.locator("article.panel", {
        has: page!.getByRole("heading", { name: "Voice output" }),
      });
      const providerSelect = panel.locator("#speech-provider");
      expect(await providerSelect.inputValue()).toBe("kokoro-stream");
      await providerSelect.selectOption("kokoro-chunked");
      const voiceSelect = panel.locator("#speech-voice");
      expect(await voiceSelect.evaluate((element) => element.tagName)).toBe(
        "SELECT",
      );
      await expect
        .poll(() => voiceSelect.locator("option").count())
        .toBe(4);
      const zhVoice = panel.locator("#speech-zh-voice");
      const jaVoice = panel.locator("#speech-ja-voice");
      expect(await zhVoice.locator("option").count()).toBe(3);
      expect(await zhVoice.locator("option").first().innerText()).toContain(
        "Automatic — zf_xiaoxiao",
      );
      expect(await jaVoice.locator("option").count()).toBe(2);
      await zhVoice.selectOption("zf_xiaoyi");
      await jaVoice.selectOption("jf_nezumi");
      await panel.getByRole("button", { name: "Save voice output" }).click();
      await page!.getByText("Voice output saved.").waitFor({ state: "visible" });
      const response = await page!.request.get(
        `${BASE_URL}/api/v1/settings/assistant`,
        { headers: { Authorization: `Bearer ${TOKEN}` } },
      );
      const body = (await response.json()) as {
        data: {
          speech: {
            provider: string;
            languageVoices: { zh: string; ja: string };
            capabilities: { languageVoices: boolean };
          };
        };
      };
      expect(body.data.speech.provider).toBe("kokoro-chunked");
      expect(body.data.speech.languageVoices).toEqual({
        zh: "zf_xiaoyi",
        ja: "jf_nezumi",
      });
      expect(body.data.speech.capabilities.languageVoices).toBe(true);
    } finally {
      await speech.server.close();
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ speech: { enabled: false } }),
      }).catch(() => undefined);
    }
  });

  it("plays the first segment while the next is still generating", async () => {
    const wav = silentWav();
    let fulfilled = 0;
    const prepare = /\/api\/v1\/speech\/prepare$/;
    const prepareStream = /\/api\/v1\/speech\/prepare\/stream$/;
    const speech = /\/api\/v1\/speech$/;
    const preview = {
      id: "prepared-chunks",
      text: "First segment. Second segment.",
      segments: ["First segment.", "Second segment."],
      characters: 30,
      originalCharacters: 30,
      summaryRequested: false,
      summaryUsed: false,
      summaryFailed: false,
      codeSkipped: false,
      truncated: false,
    };
    await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1",
          model: "kokoro",
          voice: "af_heart",
          summarize: false,
        },
      }),
    });
    await page!.addInitScript({
      content: `
        HTMLMediaElement.prototype.play = function () {
          const element = this;
          setTimeout(() => element.dispatchEvent(new Event("ended")), 600);
          return Promise.resolve();
        };
      `,
    });
    await page!.addInitScript(() => {
      const state = { starts: 0 };
      (
        window as unknown as { __loadingCueStarts: { starts: number } }
      ).__loadingCueStarts = state;
      class FakeAudioContext {
        state = "running";
        currentTime = 0;
        destination = {};
        createOscillator() {
          return {
            type: "sine",
            frequency: { setValueAtTime() {} },
            connect() {
              return this;
            },
            start() {
              state.starts += 1;
            },
            stop() {},
          };
        }
        createGain() {
          return {
            gain: {
              setValueAtTime() {},
              exponentialRampToValueAtTime() {},
            },
            connect() {
              return this;
            },
          };
        }
        resume() {
          return Promise.resolve();
        }
      }
      (window as unknown as { AudioContext: unknown }).AudioContext =
        FakeAudioContext;
    });
    await page!.goto(BASE_URL);
    await page!.route(prepare, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: preview }),
      });
    });
    await page!.route(prepareStream, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `event: done\ndata: ${JSON.stringify({
          type: "done",
          preview,
        })}\n\n`,
      });
    });
    await page!.route(speech, async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as {
        chunk?: number;
      };
      if (body.chunk === 0) {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      if (body.chunk === 1) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
      fulfilled += 1;
      await route.fulfill({
        status: 200,
        contentType: "audio/wav",
        body: wav,
      });
    });

    try {
      await openSession("Refactor session index");
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();
      const player = page!.locator(".speech-player");
      await player.getByRole("button", { name: "Show text" }).click();
      await player
        .locator(".speech-player-preview-text")
        .waitFor({ state: "visible", timeout: 10_000 });
      await expect
        .poll(
          () =>
            page!.evaluate(
              () =>
                (
                  window as unknown as {
                    __loadingCueStarts?: { starts: number };
                  }
                ).__loadingCueStarts?.starts ?? 0,
            ),
          { timeout: 2_000 },
        )
        .toBeGreaterThan(0);
      const firstAudioCueStarts = await page!.evaluate(
        () =>
          (
            window as unknown as {
              __loadingCueStarts?: { starts: number };
            }
          ).__loadingCueStarts?.starts ?? 0,
      );
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 10_000 });
      await expect.poll(() => fulfilled).toBe(1);
      expect(await player.locator(".speech-player-status").innerText()).toContain(
        "Part 1/2",
      );
      await expect
        .poll(
          () => player.getAttribute("data-phase"),
          { timeout: 2_000 },
        )
        .toBe("buffering");
      await expect
        .poll(
          () =>
            page!.evaluate(
              () =>
                (
                  window as unknown as {
                    __loadingCueStarts?: { starts: number };
                  }
                ).__loadingCueStarts?.starts ?? 0,
            ),
          { timeout: 2_000 },
        )
        .toBeGreaterThan(firstAudioCueStarts);
      await expect.poll(() => fulfilled, { timeout: 5_000 }).toBe(2);
      await expect
        .poll(
          () => player.locator(".speech-player-status").innerText(),
          { timeout: 5_000 },
        )
        .toContain("Part 2/2");

      // The complete two-chunk set is cached as one replay entry.
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
      await player.waitFor({ state: "detached" });
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .first()
        .waitFor({ state: "visible", timeout: 10_000 });
      expect(fulfilled).toBe(2);
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
    } finally {
      await page!.unroute(prepare);
      await page!.unroute(prepareStream);
      await page!.unroute(speech);
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ speech: { enabled: false } }),
      }).catch(() => undefined);
    }
  });

  it("starts audio before the formatter finishes", async () => {
    const speech = await startSpeechServer();
    let streamCalls = 0;
    let formatterFinished = false;
    const formatter = createServer((request, response) => {
      if (!request.url?.endsWith("/chat/completions")) {
        response.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        void (async () => {
          const body = JSON.parse(
            Buffer.concat(chunks).toString("utf8"),
          ) as { stream?: boolean };
          if (body.stream !== true) {
            response.writeHead(400).end();
            return;
          }
          streamCalls += 1;
          response.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
          });
          const send = (text: string) =>
            response.write(
              `data: ${JSON.stringify({
                choices: [{ delta: { content: text } }],
              })}\n\n`,
            );
          send("The migration is approved and Maya owns the change, ");

          // Do not finish the rewrite until TTS has been asked to speak the
          // first streamed clause. A batch formatter would deadlock here.
          const deadline = Date.now() + 5_000;
          while (speech.calls() === 0 && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          if (speech.calls() === 0) {
            response.end();
            return;
          }
          send(
            "while Devon owns rollback and the incident bridge stays open. ",
          );
          send("The canary limit is eighteen percent of traffic. ");
          response.write("data: [DONE]\n\n");
          formatterFinished = true;
          response.end();
        })();
      });
    });
    await new Promise<void>((resolve) => {
      formatter.listen(0, "127.0.0.1", resolve);
    });
    const formatterPort = (formatter.address() as AddressInfo).port;
    try {
      await page!.addInitScript({
        content:
          "HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };",
      });
      await page!.goto(BASE_URL);
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          speech: {
            enabled: true,
            baseUrl: speech.url,
            model: "kokoro",
            voice: "af_heart",
            format: "wav",
            summarize: true,
            alwaysSummarize: true,
            formatter: {
              baseUrl: `http://127.0.0.1:${formatterPort}/v1`,
              model: "formatter",
              timeoutMs: 5_000,
            },
          },
        }),
      });
      await openSession("Refactor session index");
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();

      const player = page!.locator(".speech-player");
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 15_000 });
      expect(streamCalls).toBe(1);
      await expect.poll(() => formatterFinished).toBe(true);
      expect(await speech.firstBody).toContain(
        "The migration is approved and Maya owns the change",
      );
      expect(speech.calls()).toBeGreaterThan(0);
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
    } finally {
      await speech.server.close();
      await new Promise<void>((resolve) => formatter.close(() => resolve()));
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          speech: { enabled: false, formatter: null },
        }),
      }).catch(() => undefined);
    }
  });
});

describe("voice output caching", () => {
  it("does not call the formatter again on replay", async () => {
    let formatterCalls = 0;
    const formatter = createServer((request, response) => {
      if (!request.url?.endsWith("/chat/completions")) {
        response.writeHead(404).end();
        return;
      }
      request.resume();
      request.on("end", () => {
        formatterCalls += 1;
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    "The index now reconciles by native session ID.",
                },
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => {
      formatter.listen(0, "127.0.0.1", resolve);
    });
    const formatterPort = (formatter.address() as AddressInfo).port;
    const speech = await startSpeechServer();
    try {
      await page!.addInitScript({
        content:
          "HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };",
      });
      await page!.goto(BASE_URL);
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          speech: {
            enabled: true,
            baseUrl: speech.url,
            model: "kokoro",
            voice: "af_heart",
            format: "wav",
            summarize: true,
            alwaysSummarize: true,
            formatter: {
              baseUrl: `http://127.0.0.1:${formatterPort}/v1`,
              model: "formatter",
              timeoutMs: 5_000,
            },
          },
        }),
      });
      await openSession("Refactor session index");
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();
      const player = page!.locator(".speech-player");
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 15_000 });
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
      await player.waitFor({ state: "detached" });
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 15_000 });
      expect(formatterCalls).toBe(1);
      expect(speech.calls()).toBe(1);
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
    } finally {
      await speech.server.close();
      await new Promise<void>((resolve) =>
        formatter.close(() => resolve()),
      );
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          speech: { enabled: false, formatter: null },
        }),
      }).catch(() => undefined);
    }
  });
  it("retries formatting after the fallback text was read", async () => {
    let formatterCalls = 0;
    const formatter = createServer((request, response) => {
      if (!request.url?.endsWith("/chat/completions")) {
        response.writeHead(404).end();
        return;
      }
      request.resume();
      request.on("end", () => {
        formatterCalls += 1;
        if (formatterCalls === 1) {
          response.writeHead(500).end();
          return;
        }
        response.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        });
        response.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  content:
                    "The index now reconciles by native session ID after the formatting retry. ",
                },
              },
            ],
          })}\n\n`,
        );
        response.write("data: [DONE]\n\n");
        response.end();
      });
    });
    await new Promise<void>((resolve) => {
      formatter.listen(0, "127.0.0.1", resolve);
    });
    const formatterPort = (formatter.address() as AddressInfo).port;
    const speech = await startSpeechServer();
    try {
      await page!.addInitScript({
        content:
          "HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };",
      });
      await page!.goto(BASE_URL);
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          speech: {
            enabled: true,
            baseUrl: speech.url,
            model: "kokoro",
            voice: "af_heart",
            format: "wav",
            summarize: true,
            alwaysSummarize: true,
            formatter: {
              baseUrl: `http://127.0.0.1:${formatterPort}/v1`,
              model: "formatter",
              timeoutMs: 5_000,
            },
          },
        }),
      });
      await openSession("Refactor session index");
      await page!
        .getByRole("button", { name: "Listen to reply" })
        .first()
        .click();

      const player = page!.locator(".speech-player");
      const retryBar = player.getByRole("button", {
        name: "Retry formatting",
      });
      await retryBar.waitFor({ state: "visible", timeout: 15_000 });
      expect(
        await player.locator(".speech-player-preview").count(),
      ).toBe(0);

      for (const theme of ["dark", "light"]) {
        await page!.evaluate((next) => {
          document.documentElement.dataset.theme = next;
        }, theme);
        for (const width of [1440, 1024, 390, 320]) {
          await page!.setViewportSize({ width, height: 900 });
          await page!.waitForTimeout(50);
          expect(
            await page!.evaluate(
              () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
            ),
          ).toBeLessThanOrEqual(0);
          expect(
            await retryBar.evaluate(
              (element) =>
                element.getBoundingClientRect().right <=
                document.documentElement.clientWidth,
            ),
          ).toBe(true);
        }
      }
      await page!.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
      });
      await page!.setViewportSize({ width: 1280, height: 800 });

      await player.getByRole("button", { name: "Show text" }).click();
      const retry = player.getByRole("button", { name: "Retry formatting" });
      await retry.waitFor({ state: "visible", timeout: 15_000 });
      expect(await player.locator(".speech-player-preview-meta").innerText())
        .toContain("Read without reformatting");

      for (const theme of ["dark", "light"]) {
        await page!.evaluate((next) => {
          document.documentElement.dataset.theme = next;
        }, theme);
        for (const width of [1440, 1024, 390, 320]) {
          await page!.setViewportSize({ width, height: 900 });
          await page!.waitForTimeout(50);
          expect(
            await page!.evaluate(
              () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
            ),
          ).toBeLessThanOrEqual(0);
          expect(
            await retry.evaluate(
              (element) =>
                element.getBoundingClientRect().right <=
                document.documentElement.clientWidth,
            ),
          ).toBe(true);
        }
      }
      await page!.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
      });
      await page!.setViewportSize({ width: 1280, height: 800 });

      const callsBeforeRetry = formatterCalls;
      await retry.click();
      await expect
        .poll(() => formatterCalls, { timeout: 15_000 })
        .toBeGreaterThan(callsBeforeRetry);
      await player
        .locator(".speech-player-preview-text")
        .waitFor({ state: "visible", timeout: 15_000 });
      await expect
        .poll(
          () => player.locator(".speech-player-preview-text").innerText(),
          { timeout: 15_000 },
        )
        .toContain("after the formatting retry");
      expect(
        await player.getByRole("button", { name: "Retry formatting" }).count(),
      ).toBe(0);
      await player
        .getByRole("button", { name: "Pause read-aloud" })
        .waitFor({ state: "visible", timeout: 15_000 });
      await player.getByRole("button", { name: "Stop read-aloud" }).click();
    } finally {
      await speech.server.close();
      await new Promise<void>((resolve) => formatter.close(() => resolve()));
      await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          speech: { enabled: false, formatter: null },
        }),
      }).catch(() => undefined);
    }
  });
});

describe("notification settings", () => {
  it("saves routing and keeps it across a reload", async () => {
    await page!.goto(`${BASE_URL}/settings?section=notifications`);
    const enabled = page!.getByLabel("Send notifications");
    await enabled.waitFor();
    if (!(await enabled.isChecked())) await enabled.check();
    await page!.getByRole("heading", { name: "Notifications" }).waitFor();
    await page!.getByLabel("Quiet hours").check();
    await page!.getByLabel("Start", { exact: true }).fill("23:00");
    await page!.getByLabel("End", { exact: true }).fill("06:00");
    await page!.getByRole("button", { name: "Save routing" }).click();
    await page!
      .getByText("Notification settings saved.")
      .waitFor({ state: "visible" });

    await page!.reload();
    await page!.getByRole("heading", { name: "Notifications" }).waitFor();

    await expect(
      page!.getByLabel("Send notifications").isChecked(),
    ).resolves.toBe(true);
    await expect(page!.getByLabel("Quiet hours").isChecked()).resolves.toBe(
      true,
    );
    await expect(
      page!.getByLabel("Start", { exact: true }).inputValue(),
    ).resolves.toBe("23:00");
  });
});

describe("sound cues", () => {
  it("saves device settings and schedules a preview", async () => {
    await page!.addInitScript(() => {
      const state = { starts: 0 };
      (
        window as unknown as { __soundCueStarts: { starts: number } }
      ).__soundCueStarts = state;
      class FakeAudioContext {
        state = "running";
        currentTime = 0;
        destination = {};
        createOscillator() {
          return {
            type: "sine",
            frequency: { setValueAtTime() {} },
            connect() {
              return this;
            },
            start() {
              state.starts += 1;
            },
            stop() {},
          };
        }
        createGain() {
          return {
            gain: {
              setValueAtTime() {},
              exponentialRampToValueAtTime() {},
            },
            connect() {
              return this;
            },
          };
        }
        resume() {
          return Promise.resolve();
        }
      }
      (window as unknown as { AudioContext: unknown }).AudioContext =
        FakeAudioContext;
    });

    await page!.goto(`${BASE_URL}/settings?section=notifications`);
    await page!.getByRole("heading", { name: "Sound cues" }).waitFor();

    const enabled = page!.getByLabel("Enable sound cues");
    await expect(enabled.isChecked()).resolves.toBe(true);
    await page!.getByLabel("Volume").selectOption("loud");
    await page!.getByRole("button", { name: "Preview attention" }).click();
    await expect
      .poll(() =>
        page!.evaluate(
          () =>
            (
              window as unknown as {
                __soundCueStarts?: { starts: number };
              }
            ).__soundCueStarts?.starts ?? 0,
        ),
      )
      .toBeGreaterThan(0);

    await enabled.uncheck();
    await page!.getByText("Saved on this device.").waitFor();
    await page!.reload();
    await page!.getByRole("heading", { name: "Sound cues" }).waitFor();
    await expect(enabled.isChecked()).resolves.toBe(false);
    await enabled.check();
    await expect(page!.getByLabel("Volume").inputValue()).resolves.toBe(
      "loud",
    );
  });
});

describe("local data", () => {
  it("keeps the cache controls and survives a reload", async () => {
    await page!.goto(`${BASE_URL}/settings?section=data`);
    await page!.getByRole("heading", { name: "Local data" }).waitFor();

    const enabled = page!.getByLabel("Cache transcripts on the hub");
    if (!(await enabled.isChecked())) await enabled.check();
    await page!.getByLabel("Maximum sessions").fill("40");
    await page!.getByRole("button", { name: "Save cache settings" }).click();
    await page!
      .getByText("Transcript cache saved.")
      .waitFor({ state: "visible" });

    await page!.reload();
    await page!.getByRole("heading", { name: "Local data" }).waitFor();
    await page!
      .locator(".settings-local .mode-badge", { hasText: "hub disk" })
      .waitFor();
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if ((await page!.getByLabel("Maximum sessions").inputValue()) === "40") break;
      await page!.waitForTimeout(100);
    }

    await expect(
      page!.getByLabel("Cache transcripts on the hub").isChecked(),
    ).resolves.toBe(true);
    await expect(
      page!.getByLabel("Maximum sessions").inputValue(),
    ).resolves.toBe("40");
  });

  it("requires a second click to clear everything", async () => {
    await page!.goto(`${BASE_URL}/settings?section=data`);
    await page!.getByRole("heading", { name: "Local data" }).waitFor();

    await page!
      .getByRole("button", { name: "Clear all local data" })
      .click();
    const confirm = page!.getByRole("button", {
      name: "Confirm clear all local data",
    });
    await confirm.waitFor();
    await page!.getByRole("button", { name: "Cancel", exact: true }).click();
    await page!
      .getByRole("button", { name: "Clear all local data" })
      .waitFor();
  });
});

describe("session export", () => {
  it("downloads a markdown transcript from the details panel", async () => {
    await openSession("Fix auth race in gateway");
    await ensureInspector("details");
    await page!.locator("#session-details").waitFor();

    const [download] = await Promise.all([
      page!.waitForEvent("download"),
      page!.getByRole("button", { name: "Export Markdown" }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(
      /^desktop-opencode-fix-auth-race-in-gateway-\d{4}-\d{2}-\d{2}\.md$/,
    );
    const path = await download.path();
    expect(path).toBeTruthy();
    const body = await readFile(path!, "utf8");
    expect(body).toContain("# Fix auth race in gateway");
  });
});

describe("manual compaction", () => {
  it("queues a compaction from the details panel", async () => {
    await openSession("Fix auth race in gateway");
    await ensureInspector("details");
    await page!.locator("#session-details").waitFor();

    await page!.getByRole("button", { name: "Compact context" }).click();
    await page!
      .getByText("Compaction queued.", { exact: true })
      .waitFor({ state: "visible", timeout: 10_000 });
  });
});

describe("overview usage", () => {
  it("reports usage and regroups it", async () => {
    await page!.goto(`${BASE_URL}/`);
    await page!.getByRole("heading", { name: "Usage" }).waitFor({ timeout: 10_000 });

    await page!.locator(".usage-table tbody tr").first().waitFor();
    const providerHeader = await page!
      .locator(".usage-table thead th")
      .first()
      .innerText();
    expect(providerHeader.toLowerCase()).toBe("provider");
    expect(await page!.locator(".usage-table tbody tr").count()).toBeGreaterThan(1);
    expect(await page!.locator(".usage-table").innerText()).toContain("OpenCode");

    await page!
      .getByRole("group", { name: "Group usage by" })
      .getByRole("button", { name: "Project" })
      .click();

    expect(
      (await page!.locator(".usage-table thead th").first().innerText()).toLowerCase(),
    ).toBe("project");
  });
});

describe("overview triage", () => {
  it("summarizes waiting work and folds operator details", async () => {
    await page!.goto(`${BASE_URL}/`);

    const needs = page!.locator(".overview-needs");
    await needs.waitFor({ timeout: 10_000 });
    await expect(needs.innerText()).resolves.toContain("need you");
    await needs.getByRole("button", { name: /Open Inbox/ }).click();
    await page!.waitForURL(/\/inbox/);

    await page!.goto(`${BASE_URL}/`);
    const health = page!.locator(".overview-health");
    await health.waitFor({ timeout: 10_000 });
    await expect(health.getAttribute("open")).resolves.toBeNull();
    await expect(health.innerText()).resolves.toContain("providers online");

    await health.locator("summary").click();
    await expect(health.getAttribute("open")).resolves.toBe("");
    await expect(health.innerText()).resolves.toMatch(/runtime/i);
    await expect(health.innerText()).resolves.toMatch(/event sequence/i);

    // The raw event log and the duplicate runtime cards are gone.
    expect(await page!.locator(".event-list").count()).toBe(0);
    expect(await page!.locator(".status-grid").count()).toBe(0);

    // Connection status lives in the sidebar dot and the Overview bottom bar,
    // not as a text pill in the topbar.
    await expect(page!.locator(".topbar-live").count()).resolves.toBe(0);
    const connection = page!.locator(".overview-connection");
    await connection.waitFor({ timeout: 10_000 });
    await expect
      .poll(() => connection.innerText())
      .toContain("Live");
    const railDot = page!.locator(".rail-footer .status-dot");
    await expect(railDot.count()).resolves.toBe(1);
    await expect(railDot.getAttribute("aria-label")).resolves.toContain(
      "Hub connection",
    );
  });
});

describe("provider state", () => {
  it("closes the provider dialog on Back without leaving Providers", async () => {
    await page!.goto(`${BASE_URL}/providers`);
    await page!.locator(".provider-row").first().waitFor({ timeout: 15_000 });
    await page!
      .locator(".provider-row")
      .first()
      .getByRole("button", { name: "Edit" })
      .click();
    const dialog = page!.locator("dialog.provider-dialog[open]");
    await dialog.waitFor({ timeout: 5_000 });
    expect(new URL(page!.url()).search).toContain("edit=");

    await page!.goBack();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });
    expect(new URL(page!.url()).pathname).toBe("/providers");
    expect(new URL(page!.url()).search).toBe("");
  });

  it("disables from the row, never probes a disabled provider, and edits above the fold", async () => {
    await page!.setViewportSize({ width: 390, height: 844 });
    await page!.goto(`${BASE_URL}/providers`);
    await page!.locator(".provider-row").first().waitFor({ timeout: 15_000 });

    // Edit is a dialog; Save stays inside the viewport on a phone.
    await page!
      .locator(".provider-row")
      .first()
      .getByRole("button", { name: "Edit" })
      .click();
    const dialog = page!.locator("dialog.provider-dialog[open]");
    await dialog.waitFor({ timeout: 5_000 });
    const save = await dialog
      .getByRole("button", { name: "Save provider" })
      .boundingBox();
    expect(save).not.toBeNull();
    const height = await page!.evaluate(() => innerHeight);
    expect(save!.y + save!.height).toBeLessThanOrEqual(height);
    await dialog.getByRole("button", { name: "Close provider form" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5_000 });

    const read = async () => {
      const response = await fetch(`${BASE_URL}/api/v1/providers`, {
        headers: { authorization: `Bearer ${TOKEN}` },
      });
      const body = (await response.json()) as {
        data: Array<{ id: string; enabled: boolean; status: string }>;
      };
      return body.data.find((provider) => provider.id === "desktop-opencode")!;
    };

    // Switch off from the row; the summary follows immediately.
    await page!.locator(".provider-row").first().getByRole("switch").click();
    await page!.locator(".provider-row.is-off").first().waitFor({ timeout: 5_000 });
    await expect(page!.locator(".providers-summary").innerText()).resolves.toContain(
      "1 disabled",
    );
    await page!.waitForTimeout(500);
    await expect(read()).resolves.toMatchObject({
      enabled: false,
      status: "unknown",
    });

    // A background tick and Check all must not probe it.
    await page!.waitForTimeout(6_000);
    await page!.getByRole("button", { name: "Check all" }).click();
    await page!.waitForTimeout(1_000);
    await expect(read()).resolves.toMatchObject({
      enabled: false,
      status: "unknown",
    });

    // Toggling again is the undo; re-enabling checks once.
    await page!.locator(".provider-row.is-off").first().getByRole("switch").click();
    await page!.waitForTimeout(1_500);
    await expect(read()).resolves.toMatchObject({
      enabled: true,
      status: "online",
    });
  }, 40_000);
});

describe("session lineage", () => {
  it("shows a fork under its parent and opens the parent", async () => {
    await openSession("Fix auth race in gateway");
    await ensureInspector("details");
    await page!.locator("#session-inspector").waitFor();
    await page!.getByRole("button", { name: "Fork session" }).click();

    // Forking opens the new session and closes the sheet. The toggle state can
    // settle either way, so drive it from the panel and retry once.
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    await page!.waitForTimeout(500);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (
        await page!.locator("#session-inspector").isVisible().catch(() => false)
      ) {
        break;
      }
      await page!
        .getByRole("button", { name: /^Inspector/ })
        .click();
      await page!.waitForTimeout(300);
    }
    await page!.locator("#session-inspector").waitFor({ timeout: 15_000 });
    const forkDetailsTab = page!.locator("#session-inspector").getByRole("tab", {
      name: "Details",
    });
    if ((await forkDetailsTab.getAttribute("aria-selected")) !== "true") {
      await forkDetailsTab.click();
    }
    await page!.locator("#session-details").waitFor({ timeout: 15_000 });

    // Wait for the panel to switch to the fork before reading the tree, or the
    // stale render for the parent is what gets clicked.
    await page!
      .locator(
        '.lineage-node[aria-current="true"][title^="desktop-opencode:ses_fake_fork_"]',
      )
      .waitFor({ timeout: 10_000 });

    const nodes = page!.locator(".lineage-node");
    expect(await nodes.count()).toBeGreaterThanOrEqual(2);
    expect(await page!.locator('.lineage-node[aria-current="true"]').count()).toBe(1);
    await expect(
      page!
        .locator('.lineage-node[title="desktop-opencode:ses_auth"] .lineage-meta')
        .innerText(),
    ).resolves.toContain("root");
    await expect(
      page!
        .locator('.lineage-node[aria-current="true"]')
        .getAttribute("aria-label"),
    ).resolves.toContain("Fork:");
    expect(
      await page!
        .locator('.lineage-node[aria-current="true"] .lineage-type-icon.fork')
        .count(),
    ).toBe(1);
    expect(
      await page!
        .getByRole("button", { name: "Open parent", exact: true })
        .isVisible(),
    ).toBe(true);

    await page!
      .locator('.lineage-node[title="desktop-opencode:ses_auth"]')
      .click();
    await page!.waitForURL(/ses_auth(\?|$)/, { timeout: 10_000 });
    await page!.waitForFunction(
      () =>
        document.querySelector(".topbar-title")?.textContent ===
        "Fix auth race in gateway",
      undefined,
      { timeout: 10_000 },
    );

    await page!
      .getByRole("button", { name: "Sessions", exact: true })
      .click();
    const forkRow = page!
      .locator(".session-list-item", {
        hasText: "Fix auth race in gateway (fork)",
      })
      .first();
    await forkRow.waitFor({ timeout: 15_000 });
    // Folder rows keep the shared title grammar and do not repeat lineage tags;
    // Details owns the fork badge.
    expect(await forkRow.locator(".session-fork-tag").count()).toBe(0);
  });

  it("orders subagents first and uses type icons without depth text", async () => {
    await openSession("Fix auth race in gateway");
    const rootRef = "desktop-opencode:ses_auth";
    const currentRef = "desktop-opencode:ses_lineage_current";
    const createdAt = Date.now();
    await page!.route(
      /\/api\/v1\/sessions\/[^/]+\/lineage$/,
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              root: rootRef,
              current: currentRef,
              truncated: false,
              nodes: [
                {
                  ref: rootRef,
                  title: "Fix auth race in gateway",
                  providerID: "desktop-opencode",
                  project: "oktoso",
                  status: "idle",
                  createdAt: createdAt - 3_000,
                  updatedAt: createdAt - 3_000,
                  depth: 0,
                  current: false,
                },
                {
                  ref: "desktop-opencode:ses_subagent_demo",
                  title: "Run auth regression",
                  parentRef: rootRef,
                  providerID: "desktop-opencode",
                  project: "oktoso",
                  status: "idle",
                  createdAt: createdAt - 2_000,
                  updatedAt: createdAt - 2_000,
                  depth: 1,
                  current: false,
                },
                {
                  ref: currentRef,
                  title: "Fix auth race in gateway (fork #1)",
                  forkRef: rootRef,
                  providerID: "desktop-opencode",
                  project: "oktoso",
                  status: "idle",
                  createdAt: createdAt - 1_000,
                  updatedAt: createdAt - 1_000,
                  depth: 1,
                  current: true,
                },
                {
                  ref: "desktop-opencode:ses_fork_nested_demo",
                  title: "Fix auth race in gateway (fork #2)",
                  forkRef: currentRef,
                  providerID: "desktop-opencode",
                  project: "oktoso",
                  status: "idle",
                  createdAt,
                  updatedAt: createdAt,
                  depth: 2,
                  current: false,
                },
              ],
            },
          }),
        });
      },
    );

    await ensureInspector("details");
    const group = page!.locator(".lineage-group-header");
    await group.waitFor({ timeout: 10_000 });
    await expect(group.getAttribute("aria-expanded")).resolves.toBe("false");
    await expect(group.innerText()).resolves.toContain("SUBAGENT");
    await expect(
      page!.locator(".lineage-subagent-body").isVisible(),
    ).resolves.toBe(false);
    expect(await page!.locator(".lineage-node:visible").count()).toBe(3);

    await group.click();
    await expect(group.getAttribute("aria-expanded")).resolves.toBe("true");
    await page!
      .locator(".lineage-subagent-body .lineage-node")
      .waitFor({ timeout: 15_000 });
    expect(await page!.locator(".lineage-node:visible").count()).toBe(4);

    const subagent = page!
      .locator(".lineage-subagent-body .lineage-node")
      .first();
    await expect(
      subagent.locator(".lineage-type-icon.subagent").count(),
    ).resolves.toBe(1);
    await expect(subagent.locator(".lineage-title").innerText()).resolves.toBe(
      "Run auth regression",
    );
    await expect(subagent.locator(".lineage-meta").count()).resolves.toBe(0);

    const current = page!.locator('.lineage-node[aria-current="true"]');
    await expect(current.getAttribute("aria-label")).resolves.toContain("Fork:");
    await expect(
      current.locator(".lineage-type-icon.fork").count(),
    ).resolves.toBe(1);
    await expect(
      page!.locator(".chat-details-section", { hasText: "Lineage" }).innerText(),
    ).resolves.not.toContain("depth");
    await page!.unroute(/\/api\/v1\/sessions\/[^/]+\/lineage$/);
  });
});

describe("message search", () => {
  it("explains when the transcript cache is off", async () => {
    // An earlier settings test leaves the cache on, so turn it off explicitly.
    await fetch(`${BASE_URL}/api/v1/settings/transcripts`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ enabled: false }),
    });

    await page!.goto(`${BASE_URL}/search?q=refresh&scope=messages`);
    await page!
      .getByText("Message search needs the transcript cache enabled.")
      .waitFor({ timeout: 10_000 });
  });

  it("searches cached transcripts and highlights the match", async () => {
    await fetch(`${BASE_URL}/api/v1/settings/transcripts`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ enabled: true }),
    });

    // Reading a session is what writes the transcript the index covers.
    await openSession("Fix auth race in gateway");
    await page!.waitForTimeout(1_500);

    await page!.goto(`${BASE_URL}/search?q=refresh&scope=messages`);
    await page!.locator(".search-hit").first().waitFor({ timeout: 10_000 });

    const hits = await page!.locator(".search-hit").count();
    expect(hits).toBeGreaterThan(0);
    expect(await page!.locator(".search-hit-snippet mark").count()).toBeGreaterThan(0);
    expect(
      (await page!.locator(".search-hit-snippet").first().innerText()).toLowerCase(),
    ).toContain("refresh");

    const apiHits = await page!.request.get(
      `${BASE_URL}/api/v1/search?q=refresh&scope=messages`,
      { headers: { Authorization: `Bearer ${TOKEN}` } },
    );
    const apiBody = (await apiHits.json()) as {
      data?: Array<{ messageID?: string }>;
    };
    expect(apiBody.data?.[0]?.messageID).toBeTruthy();

    // Opening a hit lands in the session that owns the message.
    const firstHit = page!.locator(".search-hit").first();
    expect(await firstHit.getAttribute("data-message-id")).toBeTruthy();
    await firstHit.click();
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
    expect(page!.url()).toContain("message=");
    const focusBar = page!.locator(".chat-focus-bar");
    await focusBar.waitFor({ timeout: 10_000 });
    await expect
      .poll(
        () =>
          page!
            .locator(".chat-focus-target, .chat-message.is-focused")
            .count(),
        { timeout: 10_000 },
      )
      .toBeGreaterThan(0);
    await focusBar.getByRole("button", { name: "Fork from here" }).click();
    await page!.waitForURL(/ses_fake_fork_/, { timeout: 10_000 });
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
  });

  it("keeps the scope in the URL and the back stack", async () => {
    await page!.goto(`${BASE_URL}/search?q=token`);
    await page!.getByRole("button", { name: "Messages" }).click();
    await page!.waitForURL(/scope=messages/);

    await page!.goBack();
    await page!.waitForURL(/\/search\?q=token$/);
    await expect(
      page!
        .getByRole("group", { name: "Search scope" })
        .getByRole("button", { name: "Sessions" })
        .getAttribute("aria-pressed"),
    ).resolves.toBe("true");
  });
});

describe("offline queue", () => {
  it("queues a send offline, survives a reload, and lands once", async () => {
    await useServiceWorkerPage();
    await openSession("Fix auth race in gateway");
    await page!.evaluate(() =>
      navigator.serviceWorker.ready.then(() => undefined),
    );

    let posts = 0;
    await page!.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() === "POST") posts += 1;
      await route.continue();
    });

    await page!.context().setOffline(true);
    const text = `Offline ${Date.now()}`;
    await sendPrompt(text);

    await page!
      .locator(".message-send-state.queued")
      .waitFor({ state: "visible", timeout: 15_000 });
    expect(posts).toBe(0);

    await page!.reload();
    await page!
      .locator(".chat-message.user", { hasText: text })
      .waitFor({ state: "visible", timeout: 10_000 });
    await page!
      .locator(".message-send-state.queued")
      .waitFor({ state: "visible", timeout: 15_000 });

    await page!.context().setOffline(false);
    await page!
      .locator(".message-send-state.queued")
      .waitFor({ state: "hidden", timeout: 10_000 });

    expect(posts).toBe(1);
    expect(
      await page!.locator(".chat-message.user", { hasText: text }).count(),
    ).toBe(1);
  }, 60_000);
});

describe("service worker push", () => {
  it("turns a push payload into a notification with the deep link", async () => {
    await useServiceWorkerPage();
    await page!.evaluate(() =>
      navigator.serviceWorker.ready.then(() => undefined),
    );
    const context = page!.context();
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent("serviceworker");

    expect(
      await worker.evaluate(
        () =>
          typeof (self as unknown as { PushEvent?: unknown }).PushEvent ===
          "function",
      ),
    ).toBe(true);

    await worker.evaluate(() => {
      const scope = self as unknown as { __oktosoShown: unknown[] };
      scope.__oktosoShown = [];
      ServiceWorkerRegistration.prototype.showNotification = async function (
        title: string,
        options?: NotificationOptions,
      ) {
        scope.__oktosoShown.push({ title, options });
      } as typeof ServiceWorkerRegistration.prototype.showNotification;
    });

    await worker.evaluate((data) => {
      const scope = self as unknown as {
        PushEvent: new (type: string, init: { data: string }) => Event;
      };
      self.dispatchEvent(
        new scope.PushEvent("push", { data: JSON.stringify(data) }),
      );
    }, {
      title: "Build finished",
      body: "Open the session",
      url: "/sessions/desktop-opencode%3Ases_auth?attention=per_1",
      tag: "ses_auth:permission",
      priority: "blocking",
    });

    const shown = await worker.evaluate(
      () => (self as unknown as { __oktosoShown: unknown[] }).__oktosoShown,
    );

    expect(shown).toEqual([
      {
        title: "Build finished",
        options: expect.objectContaining({
          body: "Open the session",
          tag: "ses_auth:permission",
          data: {
            url: "/sessions/desktop-opencode%3Ases_auth?attention=per_1",
          },
          requireInteraction: true,
        }),
      },
    ]);
  }, 30_000);
});

describe("automation settings", () => {
  it("pauses and resumes from the settings panel", async () => {
    await page!.goto(`${BASE_URL}/settings?section=automation`);
    await page!
      .getByRole("heading", { name: "Automation" })
      .waitFor({ timeout: 15_000 });

    await page!
      .getByRole("heading", { name: "Allowed shapes" })
      .waitFor({ timeout: 15_000 });

    await page!.getByRole("button", { name: "Pause all" }).click();
    await page!
      .getByRole("button", { name: "Resume" })
      .waitFor({ state: "visible", timeout: 15_000 });

    await page!.getByRole("button", { name: "Resume" }).click();
    await page!
      .getByRole("button", { name: "Pause all" })
      .waitFor({ state: "visible", timeout: 15_000 });
  });
});

describe("transcript loading", () => {
  async function backToSessions(): Promise<void> {
    await page!.getByRole("button", { name: "Sessions" }).first().click();
    await page!.locator(".sessions-panel").waitFor({ timeout: 10_000 });
  }

  async function newSession(title: string, prompt: string): Promise<void> {
    await page!.getByRole("button", { name: "Sessions" }).first().click();
    await page!.locator(".sessions-panel").waitFor({ timeout: 10_000 });
    await page!.getByRole("button", { name: "New session" }).click();
    await page!.getByRole("heading", { name: "New session" }).waitFor();
    await page!.getByLabel("Title").fill(title);
    if (prompt) await page!.getByLabel("First prompt").fill(prompt);
    await page!.getByRole("button", { name: "Create session" }).click();
  }

  it("shows a skeleton instead of the empty state while a cold transcript loads", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const route = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(route, async (handler) => {
      await gate;
      await handler.continue();
    });

    await openSession("Refactor session index");
    await page!
      .locator(".transcript-skeleton")
      .first()
      .waitFor({ timeout: 10_000 });
    expect(
      await page!.getByText("No messages yet. Send the first prompt below.").count(),
    ).toBe(0);
    expect(await page!.locator(".chat-panel").getAttribute("aria-busy")).toBe("true");
    expect(
      await page!.locator('.chat-panel [role="status"]').first().innerText(),
    ).toContain("Loading transcript");

    release();
    await page!.locator(".chat-message").first().waitFor({ timeout: 10_000 });
    expect(await page!.locator(".transcript-skeleton").count()).toBe(0);
    await expect(page!.locator(".chat-panel").getAttribute("aria-busy")).resolves.not.toBe(
      "true",
    );
    await page!.unroute(route);
  });

  it("renders cached messages while refreshing the transcript", async () => {
    await openSession("Fix auth race in gateway");
    await page!
      .getByText("Continue with the failing test.")
      .first()
      .waitFor({ timeout: 10_000 });
    await page!.waitForTimeout(150);
    await backToSessions();

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const route = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(route, async (handler) => {
      await gate;
      await handler.continue();
    });

    await openSession("Fix auth race in gateway");
    await page!
      .getByText("Continue with the failing test.")
      .first()
      .waitFor({ timeout: 2_000 });
    expect(await page!.locator(".transcript-skeleton").count()).toBe(0);
    expect(await page!.locator(".chat-panel").getAttribute("aria-busy")).toBe(
      "true",
    );
    await expect
      .poll(
        () =>
          page!.locator(".topbar-progress").getAttribute("data-active"),
        { timeout: 2_000 },
      )
      .toBe("true");

    release();
    await expect
      .poll(
        () =>
          page!.locator(".topbar-progress").getAttribute("data-active"),
        { timeout: 10_000 },
      )
      .toBe("false");
    await expect(
      page!.locator(".chat-panel").getAttribute("aria-busy"),
    ).resolves.toBe("false");
    await page!.unroute(route);
  });

  it("waits for a running session instead of claiming it is empty", async () => {
    // Force the header to running; the fake's own busy window is too short to
    // rely on when the runner is slow.
    const sessionRoute = /\/api\/v1\/sessions\/[^/]+$/;
    await page!.route(sessionRoute, async (handler) => {
      const response = await handler.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      body.status = "running";
      await handler.fulfill({ response, json: body });
    });

    // Empty for the first read and the one automatic re-read, then the real
    // page, so the waiting state is stable until the user asks to retry.
    let calls = 0;
    const route = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(route, async (handler) => {
      calls += 1;
      if (calls <= 2) {
        await handler.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data: [], cursor: { next: null, previous: null } }),
        });
        return;
      }
      await handler.continue();
    });

    await openSession("Refactor session index");
    await page!.getByText(/The agent is running, but no messages/).waitFor({
      timeout: 10_000,
    });
    expect(
      await page!.getByText("No messages yet. Send the first prompt below.").count(),
    ).toBe(0);

    // Let the one-shot automatic re-read happen, then retry for real.
    await page!.waitForTimeout(1_500);
    await page!.getByRole("button", { name: "Retry", exact: true }).click();
    await page!.locator(".chat-message").first().waitFor({ timeout: 10_000 });

    // Unroute deterministically. Background refreshes can still have a session
    // header (or transcript) request in flight here. Removing the last matching
    // handler while one is in flight makes Playwright continue that request on
    // its own, after which the handler's own fulfill() rejects with "Route is
    // already handled!" once the test body has finished. "wait" lets the
    // in-flight handlers complete before the interception patterns are removed.
    await page!.unrouteAll({ behavior: "wait" });
  });

  it("shows an error and Retry, never the empty state, when the load fails", async () => {
    let failing = true;
    const route = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(route, async (handler) => {
      if (failing) {
        await handler.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "internal", message: "boom" } }),
        });
        return;
      }
      await handler.continue();
    });

    await openSession("Port hub to Rust");
    const alert = page!.getByRole("alert").filter({
      has: page!.getByRole("button", { name: "Retry", exact: true }),
    });
    await alert.waitFor({ timeout: 15_000 });
    expect(
      await page!.getByText("No messages yet. Send the first prompt below.").count(),
    ).toBe(0);

    failing = false;
    await alert
      .getByRole("button", { name: "Retry", exact: true })
      .click({ timeout: 10_000 });
    await page!
      .locator(".chat-message")
      .first()
      .waitFor({ timeout: 15_000 });
    await page!.unroute(route);
  }, 45_000);

  it("keeps the empty state for a session with no prompt", async () => {
    await newSession("Empty transcript check", "");
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    await page!
      .getByText("No messages yet. Send the first prompt below.")
      .waitFor({ timeout: 10_000 });
    expect(await page!.locator(".transcript-skeleton").count()).toBe(0);
  });

  it("keeps the new-session panel open when the first prompt fails", async () => {
    // Stub in the page rather than through request routing: this path must not
    // depend on service-worker or proxy behaviour in the runner.
    await page!.addInitScript(() => {
      const original = window.fetch.bind(window);
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const method = (
          init?.method ??
          (input instanceof Request ? input.method : "GET")
        ).toUpperCase();
        if (method === "POST" && url.includes("/messages")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: { code: "internal", message: "send failed" },
              }),
              { status: 500, headers: { "content-type": "application/json" } },
            ),
          );
        }
        return original(input as RequestInfo, init);
      };
    });
    await page!.goto(BASE_URL);
    await page!.getByRole("button", { name: "Sessions" }).waitFor({ timeout: 10_000 });

    await newSession("Prompt failure check", "This prompt will fail");
    await page!
      .getByText(/Session created, but the first prompt failed/)
      .waitFor({ timeout: 10_000 });
    expect(await page!.getByRole("button", { name: "Create session" }).count()).toBe(0);
    expect(await page!.getByRole("button", { name: "Retry prompt" }).count()).toBe(1);
    expect(page!.url()).toContain("/sessions?new=1");

    await page!.getByRole("button", { name: "Open session" }).click();
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    await page!
      .getByText("No messages yet. Send the first prompt below.")
      .waitFor({ timeout: 10_000 });
  });
});

describe("handoff", () => {
  it("opens the relay picker and expands /relay into a peer prompt", async () => {
    await openSession("Fix auth race in gateway");
    await page!
      .getByRole("button", { name: "More composer actions" })
      .click();
    await page!
      .getByRole("button", { name: "Relay to a session" })
      .click();
    const picker = page!.getByRole("dialog", { name: "Relay to a session" });
    await picker.waitFor({ timeout: 10_000 });
    await picker
      .getByRole("option", { name: /Refactor session index/ })
      .click();

    const textarea = page!.locator(".chat-composer textarea");
    const draft = await textarea.inputValue();
    expect(draft).toContain("/relay desktop-opencode:ses_index");
    await textarea.fill(
      `${draft.trimEnd()} Verify the lease and reply with the result.`,
    );
    await page!.getByRole("button", { name: "Send message" }).click();

    await expect
      .poll(() => transcriptText("desktop-opencode:ses_auth"), {
        timeout: 10_000,
      })
      .toContain("[Oktoso Hub — Draft a Peer Relay]");
    const delivered = await transcriptText("desktop-opencode:ses_auth");
    expect(delivered).toContain(
      '<oktoso-relay to="desktop-opencode:ses_index">',
    );
    expect(delivered).toContain("Verify the lease and reply with the result.");
  });

  it("autocompletes /relay when the draft opens or a provider prefix is typed", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    await textarea.fill("/relay ");
    const picker = page!.getByRole("dialog", { name: "Relay to a session" });
    await picker.waitFor({ timeout: 10_000 });
    await expect
      .poll(() => picker.getByRole("option").count(), { timeout: 10_000 })
      .toBeGreaterThan(0);

    await textarea.fill("/relay desktop-opencode:");
    await expect
      .poll(() => picker.getByRole("option").count(), { timeout: 10_000 })
      .toBeGreaterThan(0);
    const option = picker.getByRole("option", {
      name: /Refactor session index/,
    });
    await option.waitFor({ timeout: 10_000 });
    await option.click();
    const clicked = await textarea.inputValue();
    expect(clicked).toMatch(/^\/relay desktop-opencode:ses_index\s$/);
    expect(clicked.slice(1)).not.toContain("/relay");
    await expect
      .poll(() => picker.count(), { timeout: 10_000 })
      .toBe(0);

    await textarea.fill("/relay ");
    await picker.waitFor({ state: "visible", timeout: 10_000 });
    await page!.keyboard.press("ArrowDown");
    await page!.keyboard.press("Enter");
    const keyboardChoice = await textarea.inputValue();
    expect(keyboardChoice).toMatch(/^\/relay \S+\s$/);
    expect(keyboardChoice.slice(1)).not.toContain("/relay");
  });

  it("closes the relay picker when the argument space is deleted", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    const composer = page!.locator(".chat-composer");
    const picker = page!.getByRole("dialog", { name: "Relay to a session" });

    await textarea.fill("/relay ");
    await picker.waitFor({ state: "visible", timeout: 10_000 });

    await textarea.press("Backspace");
    await picker.waitFor({ state: "hidden", timeout: 3_000 });
    expect(await textarea.inputValue()).toBe("/relay");

    await textarea.press("Space");
    await picker.waitFor({ state: "visible", timeout: 3_000 });
  });

  it("references a session from the composer without changing the destination", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    const picker = page!.getByRole("dialog", { name: "Reference a session" });

    await textarea.pressSequentially("hey, check session @index");
    await picker.waitFor({ state: "visible", timeout: 10_000 });
    await expect
      .poll(() => picker.getByRole("option").count(), { timeout: 10_000 })
      .toBeGreaterThan(0);

    await picker
      .getByRole("option", { name: /Refactor session index/ })
      .click();
    expect(await textarea.inputValue()).toBe(
      "hey, check session desktop-opencode:ses_index ",
    );
    await expect
      .poll(() => page!.locator(".composer-token.reference").innerText())
      .toBe("desktop-opencode:ses_index");

    await textarea.press("Control+z");
    await expect
      .poll(() => textarea.inputValue(), { timeout: 3_000 })
      .toBe("hey, check session @index");
    // Native undo restores the replaced range as a selection; collapse it
    // before typing so the next character does not overwrite the token.
    await page!.keyboard.press("End");

    await textarea.press("Escape");
    await textarea.pressSequentially(" looks wrong");
    expect(await textarea.inputValue()).toBe(
      "hey, check session @index looks wrong",
    );
    expect(await page!.locator(".composer-relay-status").count()).toBe(0);
    expect(
      await page!.getByRole("button", { name: "Send message" }).isDisabled(),
    ).toBe(false);
  });

  it("does not open the reference picker for an email address", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    await textarea.fill("mail me at foo@bar");
    await page!.waitForTimeout(300);
    expect(
      await page!.getByRole("dialog", { name: "Reference a session" }).count(),
    ).toBe(0);
  });

  it("reopens the picker when the caret enters a relay target", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    const picker = page!.getByRole("dialog", { name: "Relay to a session" });

    await textarea.fill("/relay desktop-opencode:ses_index hello");
    await expect
      .poll(() => picker.count(), { timeout: 3_000 })
      .toBe(0);

    for (let step = 0; step < 6; step += 1) {
      await textarea.press("ArrowLeft");
    }
    await picker.waitFor({ state: "visible", timeout: 3_000 });
    await expect
      .poll(() => page!.locator(".composer-token.relay-valid").innerText())
      .toBe("desktop-opencode:ses_index");

    await page!.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden", timeout: 3_000 });
    expect(await textarea.inputValue()).toBe(
      "/relay desktop-opencode:ses_index hello",
    );
  });

  it("replaces a partial relay command when a full command is pasted", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    await textarea.fill("/relay ");
    const pasted = "/relay desktop-opencode:ses_index Verify the lease.";
    await textarea.evaluate((node, text) => {
      const input = node as HTMLTextAreaElement;
      const data = new DataTransfer();
      data.setData("text/plain", text);
      input.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, pasted);
    await expect
      .poll(() => textarea.inputValue(), { timeout: 3_000 })
      .toBe(pasted);
    expect(await textarea.inputValue()).not.toContain("/relay /relay");
    await expect
      .poll(() => page!.locator(".composer-token.relay-valid").innerText())
      .toBe("desktop-opencode:ses_index");
  });

  it("shows whether a manually typed relay target is valid", async () => {
    await openSession("Fix auth race in gateway");
    const textarea = page!.locator(".chat-composer textarea");
    const status = page!.locator(".composer-relay-status");

    await textarea.fill("/relay desktop-opencode:ses_auth hello");
    await expect
      .poll(() => status.innerText(), { timeout: 10_000 })
      .toContain("current session");

    await textarea.fill("/relay desktop-opencode:ses_index hello");
    await expect
      .poll(() => status.innerText(), { timeout: 10_000 })
      .toContain("Relay to Refactor session index");

    await textarea.fill("/relay desktop-opencode:missing hello");
    await expect
      .poll(() => status.innerText(), { timeout: 10_000 })
      .toContain("No session matches this relay target.");

    await page!.getByRole("button", { name: "Send message" }).click();
    await page!
      .locator(".alert")
      .filter({ hasText: "No session matches this relay target." })
      .waitFor({ state: "visible", timeout: 3_000 });
  });


  it("shows a proposed handoff and sends it from the source chat", async () => {
    const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      data: {
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "Implement the THREED_LAUNCH_OPTIONS follow-up.",
        reason: "Handoff from the GPU Orchestrator session.",
        evidence: "queue entry 90",
      },
    });
    expect(created.ok()).toBe(true);

    await openSession("Fix auth race in gateway");
    const card = page!.locator(".handoff-card").first();
    await card.waitFor({ state: "visible", timeout: 15_000 });
    expect(await page!.locator(".chat-panel .handoff-card").count()).toBe(1);
    await expect(card.innerText()).resolves.toContain(
      "Refactor session index",
    );
    await expect(card.innerText()).resolves.toContain(
      "Evidence: queue entry 90",
    );
    await expect(card.locator(".handoff-message").inputValue()).resolves.toBe(
      "Implement the THREED_LAUNCH_OPTIONS follow-up.",
    );

    await card.getByRole("button", { name: "Send handoff" }).click();
    const receipt = page!
      .locator('.chat-panel .chat-message.handoff[data-status="sent"]', {
        hasText: "Implement the THREED_LAUNCH_OPTIONS follow-up.",
      })
      .last();
    await receipt.waitFor({ state: "visible", timeout: 10_000 });
    await expect(receipt.innerText()).resolves.toContain("Sent");
    await expect(receipt.innerText()).resolves.toContain(
      "Implement the THREED_LAUNCH_OPTIONS follow-up.",
    );
    expect(await receipt.locator(".handoff-message").count()).toBe(0);
    expect(
      await receipt.getByRole("button", { name: "Send handoff" }).count(),
    ).toBe(0);
    await expect(receipt.innerText()).resolves.toContain(
      "Session receipt queued for its next turn.",
    );

    await expect
      .poll(
        async () => {
          const response = await page!.request.get(
            `${providers[0]!.url}/api/session/ses_auth/inbox`,
          );
          if (!response.ok()) return false;
          const body = (await response.json()) as {
            data?: Array<{
              type?: string;
              payload?: { description?: string };
            }>;
          };
          return (body.data ?? []).some(
            (item) =>
              item.type === "synthetic" &&
              item.payload?.description?.startsWith("Handoff sent to"),
          );
        },
        { timeout: 10_000 },
      )
      .toBe(true);

    const inboxResponse = await page!.request.get(
      `${providers[0]!.url}/api/session/ses_auth/inbox`,
    );
    const inbox = (await inboxResponse.json()) as {
      data?: Array<{
        type?: string;
        payload?: {
          text?: string;
          metadata?: { message?: string };
        };
      }>;
    };
    const syntheticReceipt = inbox.data?.find(
      (item) => item.type === "synthetic",
    );
    expect(syntheticReceipt?.payload?.text).not.toContain(
      "Implement the THREED_LAUNCH_OPTIONS follow-up.",
    );
    expect(syntheticReceipt?.payload?.metadata?.message).toContain(
      "Implement the THREED_LAUNCH_OPTIONS follow-up.",
    );

    await page!.reload();
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    await page!
      .locator('.chat-panel .chat-message.handoff[data-status="sent"]')
      .waitFor({ state: "visible", timeout: 10_000 });
    await expect(
      page!
        .locator('.chat-panel .chat-message.handoff[data-status="sent"]')
        .innerText(),
    ).resolves.toContain("Implement the THREED_LAUNCH_OPTIONS follow-up.");

    await sendPrompt("After the handoff");
    await page!
      .locator(".chat-message.user", { hasText: "After the handoff" })
      .waitFor({ timeout: 10_000 });
    const ordered = await page!.locator(".chat-panel").evaluate((panel, text) => {
      const handoff = panel.querySelector(
        '.chat-message.handoff[data-status="sent"]',
      );
      const later = [...panel.querySelectorAll(".chat-message.user")].find(
        (element) => element.textContent?.includes(text),
      );
      if (!handoff || !later) return false;
      return Boolean(
        handoff.compareDocumentPosition(later) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }, "After the handoff");
    expect(ordered).toBe(true);
  });

  it("replies to a sent handoff in the same thread", async () => {
    const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      data: {
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "Did the lease release?",
      },
    });
    expect(created.ok()).toBe(true);
    const parent = (await created.json()) as {
      data: { id: string; threadId?: string };
    };
    const parentId = parent.data.id;

    const approved = await page!.request.post(
      `${BASE_URL}/api/v1/handoffs/${parentId}/approve`,
      {
        headers: { Authorization: `Bearer ${TOKEN}` },
        data: {},
      },
    );
    expect(approved.ok()).toBe(true);

    const replied = await page!.request.post(
      `${BASE_URL}/api/v1/handoffs/${parentId}/reply`,
      {
        headers: { Authorization: `Bearer ${TOKEN}` },
        data: {
          sourceRef: "desktop-opencode:ses_index",
          message: "Yes. The lease released cleanly.",
          evidence: "lease ae0e52fd",
        },
      },
    );
    expect(replied.ok()).toBe(true);
    const reply = (await replied.json()) as {
      data: {
        id: string;
        sourceRef: string;
        targetRef: string;
        status: string;
        threadId?: string;
        replyTo?: string;
      };
    };
    expect(reply.data).toMatchObject({
      sourceRef: "desktop-opencode:ses_index",
      targetRef: "desktop-opencode:ses_auth",
      status: "pending",
      threadId: parent.data.threadId ?? parentId,
      replyTo: parentId,
    });
    const listed = (await (
      await page!.request.get(`${BASE_URL}/api/v1/handoffs`, {
        headers: { Authorization: `Bearer ${TOKEN}` },
      })
    ).json()) as { data: Array<{ id: string; replyState?: string }> };
    expect(listed.data.find((row) => row.id === parentId)?.replyState).toBe(
      "pending",
    );
    const cancelled = await page!.request.post(
      `${BASE_URL}/api/v1/handoffs/${reply.data.id}/cancel`,
      { headers: { Authorization: `Bearer ${TOKEN}` } },
    );
    expect(cancelled.ok()).toBe(true);
  });

  it("explains an inert thread opt-in while automatic replies are off", async () => {
    const headers = { Authorization: `Bearer ${TOKEN}` };
    const off = await page!.request.put(`${BASE_URL}/api/v1/settings/handoffs`, {
      headers,
      data: { enabled: false },
    });
    expect(off.ok()).toBe(true);
    const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
      headers,
      data: {
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "Automatic reply gate check.",
        autoApproveReplies: true,
      },
    });
    expect(created.ok()).toBe(true);
    const parent = (await created.json()) as { data: { id: string } };
    const health = (await (
      await page!.request.get(`${BASE_URL}/api/v1/health`)
    ).json()) as { eventSeq: number };
    const delivered = waitForHubMessageEvent(
      "desktop-opencode:ses_index",
      "Automatic reply gate check.",
      health.eventSeq,
    );
    const approved = await page!.request.post(
      `${BASE_URL}/api/v1/handoffs/${parent.data.id}/approve`,
      { headers, data: {} },
    );
    expect(approved.ok()).toBe(true);
    // Let the hub process the outgoing handoff as a new user turn in the
    // target before the reply is proposed there; otherwise the stale-turn
    // check can cancel the fresh reply depending on provider event timing.
    await delivered;
    const replied = await page!.request.post(
      `${BASE_URL}/api/v1/handoffs/${parent.data.id}/reply`,
      {
        headers,
        data: {
          sourceRef: "desktop-opencode:ses_index",
          message: "Blocked automatic reply check.",
        },
      },
    );
    expect(replied.ok()).toBe(true);
    const reply = (await replied.json()) as {
      data: { id: string; status: string; autoApprovalReason?: string };
    };
    expect(reply.data.status).toBe("pending");
    expect(reply.data.autoApprovalReason).toBe("Automatic replies are off.");
    try {
      await openSession("Fix auth race in gateway");
      const row = page!
        .locator('.chat-panel .chat-message.handoff[data-status="sent"]', {
          hasText: "Automatic reply gate check.",
        })
        .last();
      await row.waitFor({ state: "visible", timeout: 15_000 });
      await expect
        .poll(() => row.innerText(), { timeout: 10_000 })
        .toContain("Reply waiting in Refactor session index");
      await expect
        .poll(() => row.innerText(), { timeout: 10_000 })
        .toContain("Automatic replies are off.");
      const checkbox = row.getByRole("checkbox", {
        name: /Auto-send replies in this thread/,
      });
      await checkbox.waitFor({ state: "visible", timeout: 10_000 });
      expect(await checkbox.isChecked()).toBe(true);
      expect(await checkbox.isDisabled()).toBe(true);
      await expect(row.innerText()).resolves.toContain(
        "This thread is opted in, but automatic replies are off.",
      );
      await row
        .getByRole("button", { name: "Open automatic reply settings" })
        .click();
      await expect
        .poll(() => page!.url(), { timeout: 10_000 })
        .toContain("/settings?section=automation");
      await page!
        .getByRole("heading", { name: "Handoffs" })
        .waitFor({ state: "visible", timeout: 10_000 });
    } finally {
      await page!.request.post(
        `${BASE_URL}/api/v1/handoffs/${reply.data.id}/cancel`,
        { headers, data: {} },
      );
    }
  });

  it("sends a reply automatically after enabling automatic replies and ticking the thread", async () => {
    const headers = { Authorization: `Bearer ${TOKEN}` };
    const enabled = await page!.request.put(
      `${BASE_URL}/api/v1/settings/handoffs`,
      {
        headers,
        data: {
          enabled: true,
          scope: "all",
          preset: "conservative",
          delivery: "turn",
        },
      },
    );
    expect(enabled.ok()).toBe(true);
    try {
      const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
        headers,
        data: {
          sourceRef: "desktop-opencode:ses_auth",
          targetRef: "desktop-opencode:ses_index",
          message: "Automatic reply toggle check.",
        },
      });
      expect(created.ok()).toBe(true);
      const parent = (await created.json()) as { data: { id: string } };
      const approved = await page!.request.post(
        `${BASE_URL}/api/v1/handoffs/${parent.data.id}/approve`,
        { headers, data: {} },
      );
      expect(approved.ok()).toBe(true);
      await openSession("Fix auth race in gateway");
      const row = page!
        .locator('.chat-panel .chat-message.handoff[data-status="sent"]', {
          hasText: "Automatic reply toggle check.",
        })
        .last();
      await row.waitFor({ state: "visible", timeout: 15_000 });
      const checkbox = row.getByRole("checkbox", {
        name: /Auto-send replies in this thread/,
      });
      await checkbox.waitFor({ state: "visible", timeout: 10_000 });
      await expect
        .poll(() => checkbox.isDisabled(), { timeout: 10_000 })
        .toBe(false);
      expect(await checkbox.isChecked()).toBe(false);
      await expect(row.innerText()).resolves.toContain(
        "The global limits still apply.",
      );
      const patched = page!.waitForResponse(
        (response) =>
          response.url() ===
            `${BASE_URL}/api/v1/handoffs/${parent.data.id}` &&
          response.request().method() === "PATCH",
      );
      await checkbox.click();
      expect((await patched).ok()).toBe(true);
      await expect
        .poll(() => checkbox.isChecked(), { timeout: 10_000 })
        .toBe(true);
      const replied = await page!.request.post(
        `${BASE_URL}/api/v1/handoffs/${parent.data.id}/reply`,
        {
          headers,
          data: {
            sourceRef: "desktop-opencode:ses_index",
            message: "Automatic reply toggle result.",
          },
        },
      );
      expect(replied.ok()).toBe(true);
      const reply = (await replied.json()) as {
        data: { status: string; autoApprovedAt?: number };
      };
      expect(reply.data.status).toBe("sent");
      expect(reply.data.autoApprovedAt).toEqual(expect.any(Number));
      await expect
        .poll(() => row.innerText(), { timeout: 10_000 })
        .toContain("Replied automatically");
    } finally {
      await page!.request.put(`${BASE_URL}/api/v1/settings/handoffs`, {
        headers,
        data: { enabled: false },
      });
    }
  });

  it("auto-approves an opted-in thread and exposes the policy in settings", async () => {
    const headers = { Authorization: `Bearer ${TOKEN}` };
    const enabled = await page!.request.put(
      `${BASE_URL}/api/v1/settings/handoffs`,
      {
        headers,
        data: {
          enabled: true,
          scope: "all",
          preset: "conservative",
          delivery: "turn",
        },
      },
    );
    expect(enabled.ok()).toBe(true);
    try {
      const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
        headers,
        data: {
          sourceRef: "desktop-opencode:ses_auth",
          targetRef: "desktop-opencode:ses_index",
          message: "Did the lease release?",
          autoApproveReplies: true,
        },
      });
      expect(created.ok()).toBe(true);
      const parent = (await created.json()) as { data: { id: string } };
      const approved = await page!.request.post(
        `${BASE_URL}/api/v1/handoffs/${parent.data.id}/approve`,
        { headers, data: {} },
      );
      expect(approved.ok()).toBe(true);
      await expect
        .poll(() => transcriptText("desktop-opencode:ses_index"), {
          timeout: 10_000,
        })
        .toContain("Cross-session handoff from");
      const delivered = await transcriptText("desktop-opencode:ses_index");
      expect(delivered).toContain("another agent, not by your user");
      expect(delivered).toContain("The owner approved this message");
      expect(delivered).toContain("Handoff-ID:");
      expect(delivered).toContain("Relay-Code:");
      expect(delivered).toContain("Reply only if you need");

      const replied = await page!.request.post(
        `${BASE_URL}/api/v1/handoffs/${parent.data.id}/reply`,
        {
          headers,
          data: {
            sourceRef: "desktop-opencode:ses_index",
            message: "Yes. The lease released cleanly.",
          },
        },
      );
      expect(replied.ok()).toBe(true);
      const reply = (await replied.json()) as {
        data: { status: string; autoApprovedAt?: number };
      };
      expect(reply.data.status).toBe("sent");
      expect(reply.data.autoApprovedAt).toEqual(expect.any(Number));
      await expect
        .poll(() => transcriptText("desktop-opencode:ses_auth"), {
          timeout: 10_000,
        })
        .toContain("automatic replies for this thread");
      const replyDelivered = await transcriptText("desktop-opencode:ses_auth");
      expect(replyDelivered).toContain("Cross-session handoff from");
      expect(replyDelivered).toContain("another agent, not by your user");

      const view = await page!.request.get(
        `${BASE_URL}/api/v1/settings/handoffs`,
        { headers },
      );
      expect(view.ok()).toBe(true);
      const policyView = (await view.json()) as {
        data: { policy: { enabled: boolean }; usage: { day: number } };
      };
      expect(policyView.data.policy.enabled).toBe(true);
      expect(policyView.data.usage.day).toBeGreaterThanOrEqual(1);

      await page!.goto(`${BASE_URL}/settings?section=automation`);
      const panel = page!.locator(".panel").filter({
        has: page!.getByRole("heading", { name: "Handoffs" }),
      });
      const autoToggle = panel.getByRole("checkbox", {
        name: /Auto-approve replies/,
      });
      await autoToggle.waitFor({ timeout: 10_000 });
      await expect
        .poll(async () =>
          (await panel.locator(".handoff-policy-status").textContent())?.trim(),
        )
        .toBe("On");
      const saved = page!.waitForResponse(
        (response) =>
          response.url() === `${BASE_URL}/api/v1/settings/handoffs` &&
          response.request().method() === "PUT",
      );
      await autoToggle.uncheck();
      expect((await saved).ok()).toBe(true);
      await expect(
        panel.locator(".handoff-policy-status").textContent(),
      ).resolves.toBe("Off");
      const after = await page!.request.get(
        `${BASE_URL}/api/v1/settings/handoffs`,
        { headers },
      );
      const afterView = (await after.json()) as {
        data: { policy: { enabled: boolean } };
      };
      expect(afterView.data.policy.enabled).toBe(false);
    } finally {
      await page!.request.put(`${BASE_URL}/api/v1/settings/handoffs`, {
        headers,
        data: { enabled: false },
      });
    }
  });

  it("collapses and expands a long sent handoff message", async () => {
    const longMessage = `Long handoff. ${"detail ".repeat(150)}END-OF-HANDOFF`;
    const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      data: {
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: longMessage,
        reason: "Long message.",
        evidence: "long evidence",
      },
    });
    expect(created.ok()).toBe(true);

    await openSession("Fix auth race in gateway");
    const pending = page!
      .locator('.chat-panel .handoff-card[data-status="pending"]')
      .last();
    await pending.waitFor({ state: "visible", timeout: 15_000 });
    await expect(pending.innerText()).resolves.toContain(
      "Evidence: long evidence",
    );
    await pending.getByRole("button", { name: "Send handoff" }).click();

    const sent = page!
      .locator('.chat-panel .chat-message.handoff[data-status="sent"]', {
        hasText: "END-OF-HANDOFF",
      })
      .last();
    await sent.waitFor({ state: "visible", timeout: 10_000 });
    await expect(
      sent.locator(".handoff-message-read.clamped").count(),
    ).resolves.toBe(1);
    const toggle = sent.getByRole("button", { name: "Show full message" });
    await toggle.click();
    await expect(
      sent.locator(".handoff-message-read.clamped").count(),
    ).resolves.toBe(0);
    await expect(
      sent.getByRole("button", { name: "Show less" }).count(),
    ).resolves.toBe(1);
    await expect(sent.innerText()).resolves.toContain("END-OF-HANDOFF");
  });

  it("aborts a pending handoff when the source gets a new message", async () => {
    const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      data: {
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "This proposal should be aborted.",
        reason: "Abort path.",
      },
    });
    expect(created.ok()).toBe(true);
    const body = (await created.json()) as { data: { id: string } };

    await openSession("Fix auth race in gateway");
    const pending = page!.locator(
      '.chat-panel .handoff-card[data-status="pending"]',
    );
    await pending.waitFor({ state: "visible", timeout: 15_000 });

    await sendPrompt("Moving on");
    await expect
      .poll(() => pending.count(), { timeout: 10_000 })
      .toBe(0);
    const notice = page!.locator(".handoff-notice");
    await notice.waitFor({ state: "visible", timeout: 10_000 });
    await expect(notice.innerText()).resolves.toContain(
      "Pending handoff cancelled because the session moved on.",
    );
    await notice.getByRole("button", { name: "Dismiss" }).click();
    await expect.poll(() => notice.count()).toBe(0);
    await expect
      .poll(
        async () => {
          const response = await page!.request.get(
            `${BASE_URL}/api/v1/handoffs?sourceRef=${encodeURIComponent("desktop-opencode:ses_auth")}`,
            { headers: { Authorization: `Bearer ${TOKEN}` } },
          );
          if (!response.ok()) return undefined;
          const list = (await response.json()) as {
            data?: Array<{ id: string; status: string }>;
          };
          return list.data?.find((handoff) => handoff.id === body.data.id)
            ?.status;
        },
        { timeout: 10_000 },
      )
      .toBe("cancelled");
    await page!
      .locator(".chat-message.user", { hasText: "Moving on" })
      .last()
      .waitFor({ timeout: 10_000 });
  });

  it("shows pending relays in the Inbox and cancels or sends them there", async () => {
    const created = await page!.request.post(`${BASE_URL}/api/v1/handoffs`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      data: {
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "Cancel this relay from the Inbox.",
        reason: "The Inbox should list pending relays.",
      },
    });
    expect(created.ok()).toBe(true);
    const first = (await created.json()) as { data: { id: string } };

    await page!
      .locator(".rail-nav")
      .getByRole("button", { name: "Inbox" })
      .click();
    const card = page!
      .locator(".attention-card")
      .filter({ hasText: "Relay to Refactor session index" });
    await card.waitFor({ state: "visible", timeout: 15_000 });
    expect(
      (await card.locator(".type-badge").first().textContent())?.trim(),
    ).toBe("Relay");
    await expect(card.innerText()).resolves.toContain(
      "Cancel this relay from the Inbox.",
    );
    await expect(card.innerText()).resolves.toContain(
      "The Inbox should list pending relays.",
    );

    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect
      .poll(
        async () => {
          const response = await page!.request.get(
            `${BASE_URL}/api/v1/handoffs`,
            { headers: { Authorization: `Bearer ${TOKEN}` } },
          );
          if (!response.ok()) return undefined;
          const list = (await response.json()) as {
            data?: Array<{ id: string; status: string }>;
          };
          return list.data?.find((handoff) => handoff.id === first.data.id)
            ?.status;
        },
        { timeout: 10_000 },
      )
      .toBe("cancelled");
    await expect.poll(() => card.count(), { timeout: 10_000 }).toBe(0);

    const createdSecond = await page!.request.post(
      `${BASE_URL}/api/v1/handoffs`,
      {
        headers: { Authorization: `Bearer ${TOKEN}` },
        data: {
          sourceRef: "desktop-opencode:ses_auth",
          targetRef: "desktop-opencode:ses_index",
          message: "Send this relay from the Inbox.",
          evidence: "inbox relay evidence",
        },
      },
    );
    expect(createdSecond.ok()).toBe(true);
    const second = (await createdSecond.json()) as { data: { id: string } };
    const secondCard = page!
      .locator(".attention-card")
      .filter({ hasText: "Send this relay from the Inbox." });
    await secondCard.waitFor({ state: "visible", timeout: 15_000 });
    await expect(secondCard.innerText()).resolves.toContain(
      "Evidence: inbox relay evidence",
    );
    const approved = page!.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(`/api/v1/handoffs/${second.data.id}/approve`) &&
        response.request().method() === "POST",
    );
    await secondCard
      .getByRole("button", { name: "Send relay", exact: true })
      .click();
    const approvedResponse = await approved;
    expect(approvedResponse.ok()).toBe(true);
    const approvedBody = (await approvedResponse.json()) as {
      data: { status: string };
    };
    expect(approvedBody.data.status).toBe("sent");
    await expect
      .poll(() => secondCard.count(), { timeout: 10_000 })
      .toBe(0);
  });
});

describe("route revalidation", () => {
  it("shows the cached session list while refreshing in the background", async () => {
    const sessionsButton = page!
      .locator(".rail-nav")
      .getByRole("button", { name: "Sessions" });
    const firstRow = page!
      .getByRole("button", { name: /Fix auth race in gateway/ })
      .first();

    await sessionsButton.click();
    await firstRow.waitFor({ timeout: 10_000 });
    await page!.waitForTimeout(150);

    await page!.locator(".rail-nav").getByRole("button", { name: "Inbox" }).click();
    await page!.locator(".inbox-tabs").waitFor({ timeout: 15_000 });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sessionsRoute = "**/api/v1/sessions*";
    await page!.route(sessionsRoute, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.pathname !== "/api/v1/sessions") {
        await route.continue();
        return;
      }
      await gate;
      await route.continue();
    });

    await sessionsButton.click();
    await firstRow.waitFor({ state: "visible", timeout: 2_000 });
    await expect
      .poll(
        () =>
          page!.locator(".topbar-progress").getAttribute("data-active"),
        { timeout: 2_000 },
      )
      .toBe("true");

    release();
    await expect
      .poll(
        () =>
          page!.locator(".topbar-progress").getAttribute("data-active"),
        { timeout: 15_000 },
      )
      .toBe("false");
    expect(await firstRow.isVisible()).toBe(true);
    await page!.unroute(sessionsRoute);
  });

  it("reads a cached empty search as checking, not as settled", async () => {
    const query = "no-such-query-in-the-e2e";
    await page!.goto(
      `${BASE_URL}/search?q=${encodeURIComponent(query)}&scope=sessions`,
    );
    await page!
      .getByText(`No sessions match “${query}”.`)
      .waitFor({ timeout: 10_000 });
    await page!.waitForTimeout(150);

    await page!
      .locator(".rail-nav")
      .getByRole("button", { name: "Sessions" })
      .click();
    await page!
      .getByRole("button", { name: /Fix auth race in gateway/ })
      .first()
      .waitFor({ timeout: 10_000 });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sessionsRoute = "**/api/v1/sessions*";
    await page!.route(sessionsRoute, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.pathname !== "/api/v1/sessions") {
        await route.continue();
        return;
      }
      await gate;
      await route.continue();
    });

    await page!.goBack();
    await page!
      .getByText("Checking for sessions…")
      .waitFor({ timeout: 2_000 });
    await expect
      .poll(
        () =>
          page!.locator(".topbar-progress").getAttribute("data-active"),
        { timeout: 2_000 },
      )
      .toBe("true");

    release();
    await page!
      .getByText(`No sessions match “${query}”.`)
      .waitFor({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          page!.locator(".topbar-progress").getAttribute("data-active"),
        { timeout: 15_000 },
      )
      .toBe("false");
    await page!.unroute(sessionsRoute);
  });
});

describe("drafts", () => {
  it("restores a question draft after reload", async () => {
    const id = "attention-draft-e2e";
    const key = `draft:attention:${id}`;
    const text = `Question draft ${Date.now()}`;
    const attentionRoute = "**/api/v1/attention*";
    await page!.route(attentionRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        json: {
          data: [
            {
              id,
              sessionRef: "desktop-opencode:ses_auth",
              type: "question",
              priority: "blocking",
              title: "Draft question",
              summary: "Keep this answer across reloads.",
              createdAt: Date.now(),
              actions: [{ id: "answer", label: "Answer", style: "primary" }],
              fields: [
                {
                  id: "notes",
                  label: "Notes",
                  type: "textarea",
                  placeholder: "Type the answer",
                },
              ],
            },
          ],
        },
      });
    });

    try {
      // The attention snapshot loads with the app. Reload after installing the
      // fixture so the Inbox cannot show the pre-route empty snapshot.
      await page!.reload();
      await page!
        .getByRole("button", { name: "Sessions" })
        .waitFor({ timeout: 15_000 });
      await page!.locator(".rail-nav").getByRole("button", { name: "Inbox" }).click();
      const notes = page!.getByLabel("Notes");
      await notes.waitFor({ timeout: 15_000 });
      await notes.fill(text);
      await expect
        .poll(() => page!.getByText("Draft saved").count(), {
          timeout: 3_000,
        })
        .toBeGreaterThan(0);

      await page!.reload();
      const restored = page!.getByLabel("Notes");
      await restored.waitFor({ timeout: 15_000 });
      await expect.poll(() => restored.inputValue(), { timeout: 3_000 }).toBe(
        text,
      );
    } finally {
      await page!.unroute(attentionRoute);
      await page!.request.delete(
        `${BASE_URL}/api/v1/sessions/${encodeURIComponent(key)}/draft`,
        { headers: { Authorization: `Bearer ${TOKEN}` } },
      );
    }
  });

  it("restores an edit-and-fork draft after reload", async () => {
    const text = `Fork draft ${Date.now()}`;
    await openSession("Fix auth race in gateway");
    const edit = page!
      .getByRole("button", { name: "Edit message and fork the session" })
      .first();
    await edit.waitFor({ timeout: 15_000 });

    await edit.click();
    const editor = page!.getByRole("textbox", { name: "Edit message", exact: true });
    await editor.waitFor({ timeout: 15_000 });
    await editor.fill(text);
    await expect
      .poll(() => page!.getByText("Draft saved").count(), {
        timeout: 3_000,
      })
      .toBeGreaterThan(0);

    await page!.reload();
    await page!.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    const restoredEdit = page!
      .getByRole("button", { name: "Edit message and fork the session" })
      .first();
    await restoredEdit.waitFor({ timeout: 15_000 });
    await restoredEdit.click();
    const restoredEditor = page!.getByRole("textbox", { name: "Edit message", exact: true });
    await restoredEditor.waitFor({ timeout: 15_000 });
    await expect
      .poll(() => restoredEditor.inputValue(), { timeout: 3_000 })
      .toBe(text);

    const editPanel = page!.locator(".message-edit");
    await editPanel.getByRole("button", { name: "Cancel" }).click();
    await restoredEdit.click();
    await expect
      .poll(
        () =>
          page!
            .getByRole("textbox", { name: "Edit message", exact: true })
            .inputValue(),
        { timeout: 3_000 },
      )
      .not.toBe(text);
    await page!.locator(".message-edit").getByRole("button", { name: "Cancel" }).click();
  });
});

describe("sessions unread", () => {
  it("pins unread roots above newer read sessions", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    const now = Date.now();
    const session = (
      providerID: string,
      nativeID: string,
      title: string,
      updatedAt: number,
      unread: boolean,
      status: string,
      project: string,
    ) => ({
      ref: `${providerID}:${nativeID}`,
      providerID,
      nativeID,
      title,
      project,
      directory: `/home/me/${project}`,
      status,
      unread,
      updatedAt,
      createdAt: now - 3_600_000,
    });
    const readNewer = session(
      "desktop-opencode",
      "ses_auth",
      "Fix auth race in gateway",
      now - 2 * 60_000,
      false,
      "running",
      "oktoso",
    );
    const unreadOlder = session(
      "desktop-opencode",
      "ses_index",
      "Refactor session index",
      now - 18 * 60_000,
      true,
      "idle",
      "oktoso-api",
    );
    const unreadOldest = session(
      "openwebui",
      "chat_q4",
      "Q4 planning",
      now - 22 * 60_000,
      true,
      "idle",
      "Product",
    );
    const unreadChild = {
      ...session(
        "desktop-opencode",
        "ses_child_unread",
        "Review token rotation",
        now - 17 * 60_000,
        true,
        "idle",
        "oktoso",
      ),
      parentRef: "desktop-opencode:ses_index",
    };
    const readChild = {
      ...session(
        "desktop-opencode",
        "ses_child_read",
        "Check the refresh fix",
        now - 60_000,
        false,
        "idle",
        "oktoso",
      ),
      parentRef: "desktop-opencode:ses_auth",
    };
    const sessionsRoute = /\/api\/v1\/sessions(?:\?.*)?$/;
    await current.route(sessionsRoute, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.method() !== "GET" ||
        url.pathname !== "/api/v1/sessions"
      ) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [readNewer, unreadOlder, unreadOldest, readChild, unreadChild],
          cursor: { next: null, previous: null },
        }),
      });
    });

    await current.getByRole("button", { name: "Sessions", exact: true }).click();
    const panel = current.locator(".sessions-panel");
    await panel.waitFor({ timeout: 10_000 });
    const groups = panel.locator(".session-folder-group");
    await groups.first().waitFor({ timeout: 15_000 });
    await expect(panel.locator(".panel-head p").innerText()).resolves.toContain(
      "by folder",
    );
    expect(
      await groups.locator(".session-folder-path").allInnerTexts(),
    ).toEqual(["oktoso", "oktoso-api", "Product"]);
    expect(
      await panel
        .locator(".session-folder-group .session-list-item.unread")
        .count(),
    ).toBe(2);
    expect(
      await panel.locator(".session-list-item .session-unread-dot:visible").count(),
    ).toBe(2);

    const readRow = panel.locator(".session-list-item", {
      hasText: "Fix auth race in gateway",
    });
    await readRow.waitFor({ timeout: 15_000 });
    expect(await readRow.locator(".session-unread-dot").count()).toBe(0);

    const unreadRow = panel.locator(".session-list-item", {
      hasText: "Refactor session index",
    });
    await unreadRow.waitFor({ timeout: 15_000 });
    expect(await unreadRow.locator(".session-unread-dot").count()).toBe(1);
    const unreadColor = await unreadRow
      .locator(".session-list-time .mono")
      .first()
      .evaluate((node) => getComputedStyle(node).color);
    const readColor = await readRow
      .locator(".session-list-time .mono")
      .evaluate((node) => getComputedStyle(node).color);
    expect(unreadColor).not.toBe(readColor);

    const scope = panel.getByRole("group", { name: "Session scope" });
    await scope.getByRole("button", { name: "Root", exact: true }).click();
    await expect(
      panel
        .locator(".session-list-item", { hasText: "Refactor session index" })
        .innerText(),
    ).resolves.toContain("Unread");

    await scope.getByRole("button", { name: "Subagents", exact: true }).click();
    // Subagent unread belongs to its root task, so the flat audit list has no
    // unread group and stays newest first.
    await expect
      .poll(() => panel.locator(".session-unread-group").count())
      .toBe(0);
    expect(
      await panel
        .locator(".session-list-item:visible .session-list-main strong")
        .allInnerTexts(),
    ).toEqual(["Check the refresh fix", "Review token rotation"]);

    await current.unroute(sessionsRoute);
  });

  it("keeps a watched reply from becoming unread", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    await openSession("Fix auth race in gateway");
    await current.waitForTimeout(1_000);

    let reads = 0;
    const readRoute = /\/api\/v1\/sessions\/[^/]+\/read$/;
    await current.route(readRoute, async (route) => {
      reads += 1;
      await route.continue();
    });

    await sendPrompt("Mark this read");
    await current
      .getByText("Fake reply: Mark this read")
      .waitFor({ timeout: 10_000 });
    await expect.poll(() => reads, { timeout: 15_000 }).toBeGreaterThan(0);

    await current.getByRole("button", { name: "Sessions", exact: true }).click();
    const panel = current.locator(".sessions-panel");
    await panel.waitFor({ timeout: 10_000 });
    const replied = panel.getByRole("button", {
      name: /^Fix auth race in gateway,/,
    });
    await replied.waitFor({ timeout: 15_000 });
    expect(await replied.locator(".session-unread-dot").count()).toBe(0);

    await current.unroute(readRoute);
  });

  it("clears unread on a row loaded from a deeper page after opening it", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    const now = Date.now();
    const filler = Array.from({ length: 50 }, (_, index) => ({
      ref: `desktop-opencode:ses_filler_${index}`,
      providerID: "desktop-opencode",
      nativeID: `ses_filler_${index}`,
      title: `Filler session ${index}`,
      project: "oktoso",
      directory: `/home/me/oktoso`,
      status: "idle",
      unread: false,
      updatedAt: now - (index + 5) * 1_000,
      createdAt: now - 3_600_000,
    }));
    const deep = {
      ref: "desktop-opencode:ses_index",
      providerID: "desktop-opencode",
      nativeID: "ses_index",
      title: "Refactor session index",
      project: "oktoso-api",
      directory: "/home/me/oktoso-api",
      status: "idle",
      unread: true,
      updatedAt: now - 120_000,
      createdAt: now - 3_600_000,
    };
    const sessionsRoute = /\/api\/v1\/sessions(?:\?.*)?$/;
    await current.route(sessionsRoute, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.method() !== "GET" ||
        url.pathname !== "/api/v1/sessions"
      ) {
        await route.fallback();
        return;
      }
      const pageTwo = url.searchParams.get("cursor") === "p2";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: pageTwo ? [deep] : filler,
          cursor: {
            next: pageTwo ? null : "p2",
            previous: null,
          },
        }),
      });
    });

    try {
      await current.getByRole("button", { name: "Sessions", exact: true }).click();
      const panel = current.locator(".sessions-panel");
      await panel.waitFor({ timeout: 10_000 });
      await expect
        .poll(() => panel.locator(".session-list-item").count(), {
          timeout: 15_000,
        })
        .toBe(50);
      await panel.getByRole("button", { name: "Load more" }).click();
      const row = panel.locator(".session-list-item", {
        hasText: "Refactor session index",
      });
      await row.waitFor({ timeout: 15_000 });
      expect(await row.locator(".session-unread-dot").count()).toBe(1);

      await row.click();
      await current
        .locator(".chat-composer textarea, .composer-readonly")
        .first()
        .waitFor({ timeout: 10_000 });
      await current.waitForTimeout(500);
      await current.getByRole("button", { name: "Sessions", exact: true }).click();
      await panel.waitFor({ timeout: 10_000 });
      const back = panel.locator(".session-list-item", {
        hasText: "Refactor session index",
      });
      await back.waitFor({ timeout: 15_000 });
      await expect.poll(() => back.locator(".session-unread-dot").count()).toBe(0);
    } finally {
      await current.unroute(sessionsRoute);
    }
  });
});

describe("archive session from details", () => {
  it("hides the session, shows it with archived rows, and restores it", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    const title = "Port hub to Rust";
    await openSession(title);
    await ensureInspector("details");
    const details = page!.locator("#session-details");
    await details.waitFor({ timeout: 10_000 });

    await details.getByRole("button", { name: "Archive", exact: true }).click();
    await expect
      .poll(
        () =>
          details
            .getByRole("button", { name: "Unarchive", exact: true })
            .count(),
        { timeout: 10_000 },
      )
      .toBe(1);

    await current
      .locator("#session-inspector")
      .getByRole("button", { name: "Close inspector" })
      .click();
    await current.getByRole("button", { name: "Sessions", exact: true }).click();
    await expect
      .poll(
        () =>
          current
            .locator(".session-list-item", { hasText: title })
            .count(),
        { timeout: 15_000 },
      )
      .toBe(0);

    await current.getByRole("button", { name: "Show archived" }).click();
    await expect
      .poll(
        () =>
          current
            .locator(".session-list-item", { hasText: "Archived" })
            .filter({ hasText: title })
            .count(),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0);

    await current
      .locator(".session-list-item", { hasText: title })
      .first()
      .click();
    await current.locator(".chat-composer textarea").waitFor({ timeout: 10_000 });
    await ensureInspector("details");
    const reopened = current.locator("#session-details");
    await reopened.waitFor({ timeout: 10_000 });
    await reopened.getByRole("button", { name: "Unarchive", exact: true }).click();
    await expect
      .poll(
        () =>
          reopened
            .getByRole("button", { name: "Archive", exact: true })
            .count(),
        { timeout: 10_000 },
      )
      .toBe(1);

    await current
      .locator("#session-inspector")
      .getByRole("button", { name: "Close inspector" })
      .click();
    await current.getByRole("button", { name: "Sessions", exact: true }).click();
    await expect
      .poll(
        () =>
          current
            .locator(".session-list-item", { hasText: title })
            .count(),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0);
  });
});

describe("sessions revalidation", () => {
  it("keeps Load more rows across a revalidation", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    const sessions = Array.from({ length: 100 }, (_, index) => ({
      ref: `desktop-opencode:ses_bulk_${index}`,
      providerID: "desktop-opencode",
      nativeID: `ses_bulk_${index}`,
      title: `Bulk session ${index}`,
      status: "idle",
      unread: false,
      updatedAt: Date.now() - index * 1_000,
      createdAt: Date.now() - index * 1_000 - 10_000,
    }));
    let pageOneCalls = 0;
    const sessionsRoute = /\/api\/v1\/sessions\?.*/;
    await current.route(sessionsRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const url = new URL(route.request().url());
      if (url.pathname !== "/api/v1/sessions") {
        await route.continue();
        return;
      }
      const cursor = url.searchParams.get("cursor");
      const rows = cursor === "p2" ? sessions.slice(50) : sessions.slice(0, 50);
      if (cursor !== "p2") pageOneCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: rows,
          cursor: { next: cursor === "p2" ? null : "p2", previous: null },
        }),
      });
    });

    try {
      await current.getByRole("button", { name: "Sessions", exact: true }).click();
      const panel = current.locator(".sessions-panel");
      await panel.waitFor({ timeout: 10_000 });
      const rows = panel.locator(".session-list-item");
      await expect.poll(() => rows.count(), { timeout: 15_000 }).toBe(50);

      await panel.getByRole("button", { name: "Load more" }).click();
      await expect.poll(() => rows.count(), { timeout: 15_000 }).toBe(100);

      const calls = pageOneCalls;
      await current.getByRole("button", { name: "Overview", exact: true }).click();
      await current.getByRole("button", { name: "Sessions", exact: true }).click();
      await panel.waitFor({ timeout: 10_000 });
      await expect
        .poll(() => pageOneCalls, { timeout: 15_000 })
        .toBeGreaterThan(calls);
      await expect.poll(() => rows.count(), { timeout: 15_000 }).toBe(100);
      expect(await panel.getByRole("button", { name: "Load more" }).count()).toBe(
        0,
      );
    } finally {
      await current.unroute(sessionsRoute);
    }
  });
});

function windowTranscriptMessage(id: string, text: string, at: number) {
  return {
    id,
    sessionRef: "desktop-opencode:ses_auth",
    role: id.endsWith("u") ? "user" : "assistant",
    createdAt: at,
    completedAt: at,
    parts: [{ type: "text", text }],
  };
}

async function installWindowTranscriptFixture(
  count: number,
  options: { artifactAt?: number; activityAt?: number } = {},
): Promise<{
  route: RegExp;
  requests: () => number;
  holdNextOlder: () => { started: Promise<void>; release: () => void };
}> {
  const now = Date.now();
  const day = 86_400_000;
  const all = Array.from({ length: count }, (_, index) => {
    const at = now - (count - index) * 60_000 + Math.floor(index / 70) * day;
    const id = `msg_window_${index}_${index % 2 === 0 ? "u" : "a"}`;
    if (options.activityAt === index) {
      return {
        id,
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: at,
        completedAt: at,
        parts: Array.from({ length: 12 }, (_, step) =>
          step % 3 === 0
            ? {
                type: "reasoning",
                id: `reason_window_${index}_${step}`,
                text: `Step ${step} checks whether the activity tile expands into the transcript without moving its frame.`,
              }
            : {
                type: "tool",
                id: `call_window_${index}_${step}`,
                name: "shell",
                status: "completed",
                input: { command: `echo step ${step}` },
                output: `exit 0\nstep ${step}`,
                startedAt: at - 100,
                completedAt: at,
              },
        ),
      };
    }
    if (options.artifactAt === index) {
      return {
        id,
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: at,
        completedAt: at,
        parts: [
          {
            type: "tool",
            id: `call_window_${index}`,
            name: "read",
            status: "completed",
            input: { path: `assets/window-${index}.png` },
            output: [
              { type: "text", text: "Image read successfully" },
              {
                type: "file",
                name: `assets/window-${index}.png`,
                mimeType: "image/png",
                url: ARTIFACT_PNG,
              },
            ],
            startedAt: at - 100,
            completedAt: at,
          },
        ],
      };
    }
    const long = index % 11 === 0;
    const text = long
      ? `Message ${index}\n\n${"A longer paragraph that wraps over several lines to give the windowed transcript variable row heights. ".repeat(3)}\n\n- one\n- two\n- three`
      : `Message ${index}`;
    return windowTranscriptMessage(id, text, at);
  });
  let held:
    | { started: () => void; gate: Promise<void> }
    | undefined;
  let requestCount = 0;
  const route = /\/api\/v1\/sessions\/.+\/messages\?/;
  await page!.route(route, async (handler) => {
    if (handler.request().method() !== "GET") {
      await handler.continue();
      return;
    }
    requestCount += 1;
    const url = new URL(handler.request().url());
    const cursor = url.searchParams.get("cursor");
    const limit = Number(url.searchParams.get("limit") ?? "200");
    if (cursor && held) {
      const current = held;
      held = undefined;
      current.started();
      await current.gate;
    }
    const end = cursor ? Number(cursor) : count;
    const start = Math.max(0, end - limit);
    const data = [...all.slice(start, end)].reverse();
    await handler.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data,
        cursor: { next: start > 0 ? String(start) : null },
      }),
    });
  });
  return {
    route,
    requests: () => requestCount,
    holdNextOlder: () => {
      let started!: () => void;
      let release!: () => void;
      const startedPromise = new Promise<void>((resolve) => {
        started = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      held = { started, gate };
      return { started: startedPromise, release };
    },
  };
}

describe("windowed transcript", () => {
  it("mounts a bounded window and preserves the anchor while loading older pages", async () => {
    const fixture = await installWindowTranscriptFixture(420);
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const panel = page!.locator(".chat-panel");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          panel.evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      const initialRows = await page!.locator(".chat-row").count();
      expect(initialRows).toBeLessThan(80);
      expect(await page!.locator(".chat-timeline-spacer").count()).toBeGreaterThan(0);
      await page!.getByText("Message 419").first().waitFor({ timeout: 10_000 });

      const held = fixture.holdNextOlder();
      await panel.evaluate((node) => {
        node.scrollTop = 0;
      });
      await held.started;
      await page!.waitForTimeout(120);
      const before = await page!.evaluate(() => {
        const scroller = document.querySelector(".chat-panel")!;
        const bounds = scroller.getBoundingClientRect();
        const row = Array.from(
          document.querySelectorAll<HTMLElement>(".chat-row"),
        ).find((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return rect.bottom > bounds.top + 1 && rect.top < bounds.bottom;
        });
        if (!row) return null;
        return {
          key: row.dataset.transcriptKey,
          top: row.getBoundingClientRect().top - bounds.top,
          scrollHeight: scroller.scrollHeight,
        };
      });
      expect(before).not.toBeNull();
      held.release();
      await expect
        .poll(() => fixture.requests())
        .toBeGreaterThan(1);
      await expect
        .poll(() =>
          panel.evaluate((node) => node.scrollHeight),
        )
        .toBeGreaterThan(before!.scrollHeight + 1000);
      await expect
        .poll(() =>
          page!.evaluate((expected) => {
            const scroller = document.querySelector(".chat-panel")!;
            const bounds = scroller.getBoundingClientRect();
            const row = document.querySelector<HTMLElement>(
              `.chat-row[data-transcript-key="${expected.key}"]`,
            );
            if (!row) return 999;
            return Math.abs(
              row.getBoundingClientRect().top - bounds.top - expected.top,
            );
          }, before!),
        )
        .toBeLessThan(4);
      expect(await page!.locator(".chat-row").count()).toBeLessThan(80);

      // Focusing a row keeps it mounted as a separate segment when the view
      // scrolls far away.
      const editButton = page!
        .locator(".chat-row")
        .filter({
          has: page!.getByRole("button", {
            name: "Edit message and fork the session",
          }),
        })
        .first()
        .getByRole("button", {
          name: "Edit message and fork the session",
        });
      await editButton.waitFor({ timeout: 5_000 });
      const focusKey = await editButton.evaluate(
        (node) =>
          node.closest<HTMLElement>(".chat-row")?.dataset.transcriptKey ?? "",
      );
      expect(focusKey.length).toBeGreaterThan(0);
      await editButton.focus();
      await panel.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await expect
        .poll(() =>
          page!.evaluate(
            (key) =>
              document.activeElement
                ?.closest(".chat-row")
                ?.getAttribute("data-transcript-key") === key,
            focusKey,
          ),
        )
        .toBe(true);
      await expect(
        page!.locator(`.chat-row[data-transcript-key="${focusKey}"]`).count(),
      ).resolves.toBe(1);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("mounts and centers an offscreen message deep link", async () => {
    const fixture = await installWindowTranscriptFixture(420);
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      const targetKey = "msg_window_100_u";
      await page!.goto(
        `${BASE_URL}/sessions/desktop-opencode%3Ases_auth?message=${targetKey}`,
        { waitUntil: "domcontentloaded" },
      );
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
      const target = page!.locator(
        `.chat-row[data-transcript-key="${targetKey}"]`,
      );
      await target.waitFor({ timeout: 15_000 });
      await page!.locator(".chat-focus-bar").waitFor({ timeout: 10_000 });
      await expect
        .poll(() =>
          page!.locator(".chat-focus-target, .chat-message.is-focused").count(),
        )
        .toBeGreaterThan(0);
      await expect
        .poll(() =>
          target.evaluate((node) => {
            const panel = document.querySelector(".chat-panel")!;
            const bounds = panel.getBoundingClientRect();
            const rect = node.getBoundingClientRect();
            return rect.bottom > bounds.top && rect.top < bounds.bottom;
          }),
        )
        .toBe(true);
      expect(await page!.locator(".chat-row").count()).toBeLessThan(80);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("locates an artifact step in an offscreen virtualized row", async () => {
    const fixture = await installWindowTranscriptFixture(260, {
      artifactAt: 221,
    });
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          page!.locator(".chat-panel").evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      const targetKey = "activity:msg_window_221_a";
      await expect(
        page!.locator(`.chat-row[data-transcript-key="${targetKey}"]`).count(),
      ).resolves.toBe(0);

      await ensureInspector("artifacts");
      const panel = page!.locator("#session-artifacts");
      await panel.waitFor({ timeout: 10_000 });
      const thumb = panel.locator(".artifact-thumb").first();
      await expect.poll(() => thumb.isEnabled()).toBe(true);
      await thumb.click();
      const viewer = page!.locator(".media-viewer");
      await viewer.waitFor({ timeout: 10_000 });
      await viewer.getByRole("button", { name: "Show in chat" }).click();
      await viewer.waitFor({ state: "detached", timeout: 5_000 });

      const target = page!.locator(
        `.chat-row[data-transcript-key="${targetKey}"]`,
      );
      await target.waitFor({ timeout: 10_000 });
      const located = page!.locator('.activity-tile[data-located="true"]');
      await located.waitFor({ state: "visible", timeout: 10_000 });
      await expect
        .poll(() =>
          target.evaluate((node) => {
            const bounds = document
              .querySelector(".chat-panel")!
              .getBoundingClientRect();
            const rect = node.getBoundingClientRect();
            return rect.bottom > bounds.top && rect.top < bounds.bottom;
          }),
        )
        .toBe(true);
      await expect
        .poll(() =>
          page!.evaluate(
            () =>
              document.activeElement?.classList.contains("activity-tile") ??
              false,
          ),
        )
        .toBe(true);
      // An open step keeps its row mounted even after focus moves elsewhere
      // and the view scrolls far away.
      await located.click();
      await expect.poll(() => target.locator(".activity-step").count()).toBe(1);
      await page!.locator(".chat-composer textarea").focus();
      await panel.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await page!.waitForTimeout(250);
      await expect(target.count()).resolves.toBe(1);
      await expect(
        target.locator(".activity-step").count(),
      ).resolves.toBe(1);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("counts older-page artifacts lazily and opens them on demand", async () => {
    const fixture = await installWindowTranscriptFixture(260, {
      artifactAt: 10,
    });
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const panel = page!.locator(".chat-panel");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      const inspectorToggle = page!.getByRole("button", { name: /^Inspector/ });
      await expect
        .poll(() => inspectorToggle.getAttribute("aria-label"))
        .toBe("Inspector");

      await expect
        .poll(
          async () => {
            await panel.evaluate((node) => {
              node.scrollTop = 0;
            });
            return fixture.requests();
          },
          { timeout: 10_000 },
        )
        .toBeGreaterThan(1);
      await expect
        .poll(() => inspectorToggle.getAttribute("aria-label"))
        .toBe("Inspector, 1 item");

      await ensureInspector("artifacts");
      const artifactPanel = page!.locator("#session-artifacts");
      await expect
        .poll(() => artifactPanel.locator(".artifact-thumb").count())
        .toBe(1);
      expect(
        await artifactPanel.locator(".artifact-thumb").first().getAttribute("title"),
      ).toContain("window-10.png");
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("does not re-render or reflow the transcript on single-line keystrokes", async () => {
    const fixture = await installWindowTranscriptFixture(240);
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          page!.locator(".chat-panel").evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      const composer = page!.locator(".chat-composer textarea");
      await composer.click();
      await page!.evaluate(() => {
        const audit = window as Window & {
          __OKTOSO_TRACE_TRANSCRIPT_RENDERS__?: boolean;
          __OKTOSO_TRANSCRIPT_RENDERS__?: number;
          __audit?: {
            recording: boolean;
            mutations: number;
            reads: number;
            textareaStyle: number;
          };
          __auditBaseline?: {
            scrollTop: number;
            scrollHeight: number;
            clientHeight: number;
            rect: number[];
            textareaHeight: number;
          };
        };
        const panel = document.querySelector(".chat-panel")!;
        const textarea = document.querySelector(".chat-composer textarea")!;
        const rect = panel.getBoundingClientRect();
        audit.__auditBaseline = {
          scrollTop: panel.scrollTop,
          scrollHeight: panel.scrollHeight,
          clientHeight: panel.clientHeight,
          rect: [rect.x, rect.y, rect.width, rect.height],
          textareaHeight: textarea.getBoundingClientRect().height,
        };
        audit.__OKTOSO_TRACE_TRANSCRIPT_RENDERS__ = true;
        audit.__OKTOSO_TRANSCRIPT_RENDERS__ = 0;
        const state = {
          recording: true,
          mutations: 0,
          reads: 0,
          textareaStyle: 0,
        };
        audit.__audit = state;
        const ignored = (node: Node) => {
          const element =
            node instanceof Element ? node : node.parentElement;
          return Boolean(element?.closest(".attention-age"));
        };
        new MutationObserver((records) => {
          if (!state.recording) return;
          for (const record of records) {
            if (ignored(record.target)) continue;
            state.mutations += 1;
          }
        }).observe(panel, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        new MutationObserver((records) => {
          if (state.recording) state.textareaStyle += records.length;
        }).observe(textarea, {
          attributes: true,
          attributeFilter: ["style"],
        });
        const descriptor = Object.getOwnPropertyDescriptor(
          Element.prototype,
          "scrollHeight",
        )!;
        Object.defineProperty(Element.prototype, "scrollHeight", {
          configurable: true,
          get() {
            const element = this as Element;
            if (
              state.recording &&
              (element.closest(".chat-composer") ||
                element.classList.contains("chat-panel"))
            ) {
              state.reads += 1;
            }
            return descriptor.get!.call(this);
          },
        });
      });
      await composer.pressSequentially("hello");
      await page!.waitForTimeout(150);
      const result = await page!.evaluate(() => {
        const audit = window as Window & {
          __OKTOSO_TRANSCRIPT_RENDERS__?: number;
          __audit?: {
            recording: boolean;
            mutations: number;
            reads: number;
            textareaStyle: number;
          };
          __auditBaseline?: {
            scrollTop: number;
            scrollHeight: number;
            clientHeight: number;
            rect: number[];
            textareaHeight: number;
          };
        };
        const state = audit.__audit!;
        state.recording = false;
        const panel = document.querySelector(".chat-panel")!;
        const textarea = document.querySelector(".chat-composer textarea")!;
        const rect = panel.getBoundingClientRect();
        return {
          renders: audit.__OKTOSO_TRANSCRIPT_RENDERS__,
          mutations: state.mutations,
          reads: state.reads,
          textareaStyle: state.textareaStyle,
          baseline: audit.__auditBaseline,
          after: {
            scrollTop: panel.scrollTop,
            scrollHeight: panel.scrollHeight,
            clientHeight: panel.clientHeight,
            rect: [rect.x, rect.y, rect.width, rect.height],
            textareaHeight: textarea.getBoundingClientRect().height,
          },
        };
      });
      expect(result.renders).toBe(0);
      expect(result.mutations).toBe(0);
      expect(result.reads).toBe(0);
      expect(result.textareaStyle).toBe(0);
      expect(result.after).toEqual(result.baseline);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("restores the keyed row anchor across reload and back/forward", async () => {
    const fixture = await installWindowTranscriptFixture(420);
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const panel = page!.locator(".chat-panel");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          panel.evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      await panel.evaluate((node) => {
        node.scrollTop = 12000;
      });
      await page!.waitForTimeout(250);
      const captureAnchor = () =>
        page!.evaluate(() => {
          const scroller = document.querySelector(".chat-panel")!;
          const bounds = scroller.getBoundingClientRect();
          const row = Array.from(
            document.querySelectorAll<HTMLElement>(".chat-row"),
          ).find((candidate) => {
            const rect = candidate.getBoundingClientRect();
            return rect.bottom > bounds.top + 1 && rect.top < bounds.bottom;
          });
          return row
            ? {
                key: row.dataset.transcriptKey ?? "",
                top: row.getBoundingClientRect().top - bounds.top,
              }
            : null;
        });
      const anchor = await captureAnchor();
      expect(anchor).not.toBeNull();
      const expectAnchor = async (expected: { key: string; top: number }) =>
        expect
          .poll(() =>
            page!.evaluate((value) => {
              const scroller = document.querySelector(".chat-panel")!;
              const bounds = scroller.getBoundingClientRect();
              const row = document.querySelector<HTMLElement>(
                `.chat-row[data-transcript-key="${value.key}"]`,
              );
              if (!row) return 999;
              return Math.abs(
                row.getBoundingClientRect().top - bounds.top - value.top,
              );
            }, expected),
          )
          .toBeLessThan(4);

      await page!.reload({ waitUntil: "domcontentloaded" });
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expectAnchor(anchor!);

      // Reload the bare session URL (the wide-screen Inspector auto-open
      // replaces the same entry before the timeline mounts).
      await page!.evaluate(() => {
        const url = new URL(window.location.href);
        url.searchParams.delete("inspector");
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}`,
        );
      });
      await page!.reload({ waitUntil: "domcontentloaded" });
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expectAnchor(anchor!);

      await page!.goBack();
      await page!.waitForURL(/\/sessions$/);
      await page!.goForward();
      await page!.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expectAnchor(anchor!);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("keeps the reading row anchored across a panel width change", async () => {
    const fixture = await installWindowTranscriptFixture(420);
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const panel = page!.locator(".chat-panel");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          panel.evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      await panel.evaluate((node) => {
        node.scrollTop = 12000;
      });
      await page!.waitForTimeout(250);
      const anchor = await page!.evaluate(() => {
        const scroller = document.querySelector(".chat-panel")!;
        const bounds = scroller.getBoundingClientRect();
        const row = Array.from(
          document.querySelectorAll<HTMLElement>(".chat-row"),
        ).find((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return rect.bottom > bounds.top + 1 && rect.top < bounds.bottom;
        });
        return row
          ? {
              key: row.dataset.transcriptKey ?? "",
              top: row.getBoundingClientRect().top - bounds.top,
              width: scroller.getBoundingClientRect().width,
            }
          : null;
      });
      expect(anchor).not.toBeNull();
      await page!.setViewportSize({ width: 1024, height: 900 });
      await expect
        .poll(() =>
          panel.evaluate((node) => node.getBoundingClientRect().width),
        )
        .not.toBe(anchor!.width);
      await expect
        .poll(() =>
          page!.evaluate((value) => {
            const scroller = document.querySelector(".chat-panel")!;
            const bounds = scroller.getBoundingClientRect();
            const row = document.querySelector<HTMLElement>(
              `.chat-row[data-transcript-key="${value.key}"]`,
            );
            if (!row) return 999;
            return Math.abs(
              row.getBoundingClientRect().top - bounds.top - value.top,
            );
          }, anchor!),
        )
        .toBeLessThan(4);
      expect(await page!.locator(".chat-row").count()).toBeLessThan(80);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("restores each entry anchor across same-session Inspector pushes", async () => {
    const fixture = await installWindowTranscriptFixture(420);
    try {
      await page!.setViewportSize({ width: 1024, height: 900 });
      await openSession("Fix auth race in gateway");
      const panel = page!.locator(".chat-panel");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          panel.evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      await panel.evaluate((node) => {
        node.scrollTop = 12000;
      });
      await page!.waitForTimeout(250);
      const anchor = await page!.evaluate(() => {
        const scroller = document.querySelector(".chat-panel")!;
        const bounds = scroller.getBoundingClientRect();
        const row = Array.from(
          document.querySelectorAll<HTMLElement>(".chat-row"),
        ).find((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return rect.bottom > bounds.top + 1 && rect.top < bounds.bottom;
        });
        return row
          ? { key: row.dataset.transcriptKey ?? "", top: row.getBoundingClientRect().top - bounds.top }
          : null;
      });
      expect(anchor).not.toBeNull();

      // On overlay widths the Inspector pushes a same-session history entry.
      await page!.getByRole("button", { name: /^Inspector/ }).click();
      await page!.locator("#session-inspector").waitFor({ timeout: 10_000 });
      expect(new URL(page!.url()).search).toContain("inspector=details");
      await panel.evaluate((node) => {
        node.scrollTop = 0;
      });
      await page!.waitForTimeout(150);
      await page!.goBack();
      await expect
        .poll(() => new URL(page!.url()).search)
        .not.toContain("inspector");
      await expect
        .poll(() =>
          page!.evaluate((value) => {
            const scroller = document.querySelector(".chat-panel")!;
            const bounds = scroller.getBoundingClientRect();
            const row = document.querySelector<HTMLElement>(
              `.chat-row[data-transcript-key="${value.key}"]`,
            );
            if (!row) return 999;
            return Math.abs(
              row.getBoundingClientRect().top - bounds.top - value.top,
            );
          }, anchor!),
        )
        .toBeLessThan(4);
    } finally {
      await page!.unroute(fixture.route);
    }
  });

  it("keeps the transcript frame fixed when a step opens on mobile", async () => {
    const fixture = await installWindowTranscriptFixture(30, {
      activityAt: 29,
    });
    const attentionRoute = /\/api\/v1\/attention(?:\?|$)/;
    await page!.route(attentionRoute, async (handler) => {
      await handler.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [] }),
      });
    });
    try {
      await page!.setViewportSize({ width: 390, height: 844 });
      await openSession("Fix auth race in gateway");
      const panel = page!.locator(".chat-panel");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      await expect
        .poll(() =>
          panel.evaluate(
            (node) =>
              node.scrollHeight - node.scrollTop - node.clientHeight,
          ),
        )
        .toBeLessThan(80);
      await page!.locator(".agent-activity-toggle").last().click();
      await page!
        .locator('.activity-tile[data-kind="think"]')
        .last()
        .click();
      await page!.locator(".activity-step").waitFor({ timeout: 5_000 });
      await page!.waitForTimeout(500);
      const geometry = await page!.evaluate(() => {
        const transcript = document.querySelector(".chat-transcript")!;
        const scroller = document.querySelector(".chat-panel")!;
        const step = document.querySelector(".activity-step")!;
        const transcriptRect = transcript.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        const stepRect = step.getBoundingClientRect();
        return {
          transcriptScrollTop: transcript.scrollTop,
          transcriptTop: transcriptRect.top,
          scrollerTop: scrollerRect.top,
          scrollerBottom: scrollerRect.bottom,
          stepTop: stepRect.top,
          stepBottom: stepRect.bottom,
        };
      });
      expect(geometry.transcriptScrollTop).toBe(0);
      expect(
        Math.abs(geometry.scrollerTop - geometry.transcriptTop - 1),
      ).toBeLessThanOrEqual(1);
      expect(geometry.stepTop).toBeGreaterThanOrEqual(geometry.scrollerTop);
      expect(geometry.stepBottom).toBeLessThanOrEqual(geometry.scrollerBottom);
    } finally {
      await page!.unroute(fixture.route);
      await page!.unroute(attentionRoute);
    }
  });

  it("stops loading older pages at the loaded-message ceiling", async () => {
    const messages = Array.from({ length: 5000 }, (_, index) =>
      windowTranscriptMessage(
        `msg_ceiling_${index}_${index % 2 === 0 ? "u" : "a"}`,
        `Message ${index}`,
        Date.now() - (5000 - index) * 60_000,
      ),
    );
    const requests: Array<{ cursor: string | null; limit: number }> = [];
    const route = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(route, async (handler) => {
      if (handler.request().method() !== "GET") {
        await handler.continue();
        return;
      }
      const url = new URL(handler.request().url());
      const cursor = url.searchParams.get("cursor");
      const limit = Number(url.searchParams.get("limit") ?? "200");
      requests.push({ cursor, limit });
      if (cursor === "older") {
        // The older page is limited to the remaining allowance (150), not a
        // full 200-message page, so the total lands exactly on the cap.
        await handler.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: messages.slice(0, 150).reverse().slice(0, limit),
            cursor: { next: "more" },
          }),
        });
        return;
      }
      await handler.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: messages.slice(150).reverse(),
          cursor: { next: "older" },
        }),
      });
    });
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      await page!.locator(".chat-row").first().waitFor({ timeout: 15_000 });
      const panel = page!.locator(".chat-panel");
      await expect
        .poll(
          async () => {
            await panel.evaluate((node) => {
              node.scrollTop = 0;
            });
            return requests.length;
          },
          { timeout: 10_000 },
        )
        .toBeGreaterThanOrEqual(2);
      await page!
        .locator(".chat-history-ceiling")
        .waitFor({ timeout: 10_000 });
      expect(requests[1]?.limit).toBe(150);
      const before = requests.length;
      await panel.evaluate((node) => {
        node.scrollTop = 0;
      });
      await page!.waitForTimeout(300);
      expect(requests.length).toBe(before);
      expect(await page!.locator(".chat-row").count()).toBeLessThan(80);
    } finally {
      await page!.unroute(route);
    }
  });
});


describe("activity mini thumbnails", () => {
  it("shows collapsed image dots and expanded image tiles from tool output", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_activity_thumbs",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "tool",
            id: "call_e2e_thumbs_multi",
            name: "read",
            status: "completed",
            input: { path: "assets/hero.png" },
            output: [
              { type: "text", text: "Image read successfully" },
              {
                type: "file",
                name: "assets/hero.png",
                mimeType: "image/png",
                url: ARTIFACT_PNG,
              },
              {
                type: "file",
                name: "assets/second.png",
                mimeType: "image/png",
                url: "data:image/png;base64,AAAA",
              },
            ],
            startedAt: now - 3_000,
            completedAt: now - 2_000,
          },
          {
            type: "tool",
            id: "call_e2e_thumbs_single",
            name: "read",
            status: "completed",
            input: { path: "assets/alt.png" },
            output: [
              { type: "text", text: "Image read successfully" },
              {
                type: "file",
                name: "assets/alt.png",
                mimeType: "image/png",
                url: ARTIFACT_PNG,
              },
            ],
            startedAt: now - 2_000,
            completedAt: now - 1_500,
          },
          {
            type: "tool",
            id: "call_e2e_thumbs_broken",
            name: "read",
            status: "completed",
            input: { path: "assets/broken.png" },
            output: [
              { type: "text", text: "Image read successfully" },
              {
                type: "file",
                name: "assets/broken.png",
                mimeType: "image/png",
                url: "data:image/png;base64,AAAA",
              },
            ],
            startedAt: now - 1_000,
            completedAt: now - 500,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const activity = page!
        .locator(".agent-activity")
        .filter({ has: page!.locator(".activity-dot.is-image") })
        .first();
      await activity.waitFor({ timeout: 15_000 });
      const dots = activity.locator(".activity-dot.is-image");
      await expect.poll(() => dots.count()).toBe(3);
      await expect
        .poll(() => activity.locator(".agent-activity-dots").getAttribute("aria-hidden"))
        .toBe("true");
      await expect.poll(() => dots.locator("img").count()).toBe(2);
      await expect.poll(() => activity.locator(".activity-dot.is-image.is-unavailable").count()).toBe(1);
      await expect
        .poll(() =>
          dots
            .locator("img")
            .evaluateAll((images) =>
              images.every(
                (image) =>
                  image instanceof HTMLImageElement &&
                  image.complete &&
                  image.naturalWidth > 0,
              ),
            ),
        )
        .toBe(true);
      const brokenAnimation = await activity
        .locator(".activity-dot.is-image.is-unavailable .activity-dot-skeleton")
        .evaluate((node) => getComputedStyle(node).animationName);
      expect(brokenAnimation).toBe("none");

      await activity.locator(".agent-activity-toggle").click();
      const expandedActivity = page!
        .locator(".agent-activity.expanded")
        .filter({ has: page!.locator(".activity-tile.is-image-step") })
        .first();
      const tiles = expandedActivity.locator(".activity-tile.is-image-step");
      await expect.poll(() => tiles.count()).toBe(3);
      const first = tiles.first();
      const label = await first.getAttribute("aria-label");
      expect(label).toContain("2 images");
      expect(label).toContain("hero.png");
      expect(await first.getAttribute("title")).toContain("hero.png");
      await expect.poll(() => first.locator(".activity-tile-image-count").innerText()).toBe("×2");
      await expect.poll(() => tiles.locator("img").count()).toBe(2);
      await expect
        .poll(() =>
          tiles
            .locator("img")
            .evaluateAll((images) =>
              images.every(
                (image) =>
                  image instanceof HTMLImageElement &&
                  image.complete &&
                  image.naturalWidth > 0,
              ),
            ),
        )
        .toBe(true);
      await expect.poll(() => expandedActivity.locator(".activity-tile.is-image-step.is-unavailable").count()).toBe(1);
      await first.click();
      await expect
        .poll(() => expandedActivity.locator(".activity-step").count())
        .toBe(1);
    } finally {
      await page!.unroute(messagesRoute);
    }
  });

  it("traverses images across the open agent activity with arrows and buttons", async () => {
    const now = Date.now();
    const messagesRoute = /\/api\/v1\/sessions\/.+\/messages\?/;
    await page!.route(messagesRoute, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      body.data.unshift({
        id: "msg_e2e_activity_image_nav",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        createdAt: now,
        completedAt: now,
        parts: [
          {
            type: "tool",
            id: "call_e2e_nav_first",
            name: "read",
            status: "completed",
            input: { path: "assets/first.png" },
            output: [
              { type: "text", text: "Image read successfully" },
              {
                type: "file",
                name: "assets/first.png",
                mimeType: "image/png",
                url: ARTIFACT_PNG,
              },
            ],
            startedAt: now - 2_000,
            completedAt: now - 1_000,
          },
          {
            type: "tool",
            id: "call_e2e_nav_second",
            name: "read",
            status: "completed",
            input: { path: "assets/second.png" },
            output: [
              { type: "text", text: "Image read successfully" },
              {
                type: "file",
                name: "assets/second.png",
                mimeType: "image/png",
                url: ARTIFACT_PNG,
              },
            ],
            startedAt: now - 1_000,
            completedAt: now - 500,
          },
        ],
      });
      await route.fulfill({ response, json: body });
    });
    try {
      await page!.setViewportSize({ width: 1440, height: 900 });
      await openSession("Fix auth race in gateway");
      const activity = page!
        .locator(".agent-activity")
        .filter({ has: page!.locator(".activity-dot.is-image") })
        .first();
      await activity.waitFor({ timeout: 15_000 });
      await activity.locator(".agent-activity-toggle").click();
      const expanded = page!
        .locator(".agent-activity.expanded")
        .filter({ has: page!.locator(".activity-tile.is-image-step") })
        .first();
      await expanded.locator(".activity-tile.is-image-step").first().click();
      const step = expanded.locator(".activity-step");
      await step.waitFor({ timeout: 10_000 });
      await step.locator(".activity-step-images img.media-openable").first().click();

      const viewer = page!.locator(".media-viewer");
      await viewer.waitFor({ timeout: 10_000 });
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "assets/first.png",
      );
      await expect(viewer.locator(".media-viewer-hint").innerText()).resolves.toContain(
        "← → switch images",
      );
      await expect(viewer.getByRole("button", { name: "Previous image" }).count()).resolves.toBe(0);
      await expect(viewer.getByRole("button", { name: "Next image" }).count()).resolves.toBe(1);

      await page!.keyboard.press("ArrowRight");
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "assets/second.png",
      );
      await expect(viewer.getByRole("button", { name: "Previous image" }).count()).resolves.toBe(1);
      await expect(viewer.getByRole("button", { name: "Next image" }).count()).resolves.toBe(0);

      await page!.keyboard.press("ArrowLeft");
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "assets/first.png",
      );
      await viewer.getByRole("button", { name: "Next image" }).click();
      await expect(viewer.locator(".media-viewer-title").innerText()).resolves.toBe(
        "assets/second.png",
      );
    } finally {
      await page!.unroute(messagesRoute);
    }
  });
});

describe("delete session from details", () => {
  it("deletes the session and leaves the chat", async () => {
    if (!page) throw new Error("The E2E page is not ready");
    const current = page;
    await openSession("Fix auth race in gateway");
    await ensureInspector("details");
    const details = current.locator("#session-details");
    await details.waitFor({ timeout: 10_000 });

    await details.getByRole("button", { name: /^Delete/ }).click();
    await details.getByRole("button", { name: "Delete session" }).click();

    await expect
      .poll(() => current.locator(".chat-composer textarea").count(), {
        timeout: 10_000,
      })
      .toBe(0);
    await expect
      .poll(
        () =>
          current
            .getByRole("button", {
              name: /^Fix auth race in gateway(?:,|$)/,
            })
            .count(),
        { timeout: 15_000 },
      )
      .toBe(0);
  });
});

describe("turn retry review", () => {
  it("reviews a failed turn before retrying and lets the model change first", async () => {
    const attentionRoute = /\/api\/v1\/attention(?:\?|$)/;
    await page!.route(attentionRoute, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [] }),
      });
    });
    await page!.route(
      /\/api\/v1\/providers\/desktop-opencode\/options$/,
      async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as {
          models: Array<{ id: string; label: string; provider?: string }>;
        };
        await route.fulfill({
          response,
          json: {
            ...body,
            models: [
              ...body.models,
              {
                id: "commandcode/deepseek-v4.1-flash",
                label: "DeepSeek V4.1 Flash",
                provider: "commandcode",
              },
            ],
          },
        });
      },
    );
    let previewMessageId = "";
    let retryPosts = 0;
    await page!.route(
      /\/api\/v1\/sessions\/[^/]+\/retry\/preview\?.*$/,
      async (route) => {
        previewMessageId =
          new URL(route.request().url()).searchParams.get("messageId") ?? "";
        await route.continue();
      },
    );
    await page!.route(/\/api\/v1\/sessions\/[^/]+\/retry$/, async (route) => {
      retryPosts += 1;
      await route.continue();
    });

    await openSession("Port hub to Rust");
    const errorCard = page!.locator(".message-error");
    await errorCard.waitFor({ timeout: 15_000 });
    await errorCard.getByRole("button", { name: "Retry turn" }).click();

    const panel = page!.locator(".retry-review");
    await panel.waitFor({ timeout: 5_000 });
    await expect.poll(() => previewMessageId).toBe("msg_rust_error");
    expect(retryPosts).toBe(0);
    expect(await panel.locator(".retry-review-prompt").innerText()).toContain(
      "Port the hub to Rust.",
    );
    expect(await panel.locator(".retry-review-model").innerText()).toContain(
      "Claude Sonnet",
    );
    await expect
      .poll(() => panel.locator(".retry-review-effect").innerText())
      .toContain("Removes the partial output from this turn.");
    expect(await panel.innerText()).toContain("Continue keeps the partial work.");
    for (const theme of ["dark", "light"]) {
      await page!.evaluate((next) => {
        document.documentElement.dataset.theme = next;
      }, theme);
      for (const width of [1440, 1024, 390, 320]) {
        await page!.setViewportSize({ width, height: 900 });
        await page!.waitForTimeout(40);
        const geometry = await page!.evaluate(() => {
          const node = document.querySelector<HTMLElement>(".retry-review");
          if (!node) return undefined;
          const rect = node.getBoundingClientRect();
          return {
            overflow:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
            panelOverflow: node.scrollWidth - node.clientWidth,
            left: rect.left,
            right: rect.right,
            viewport: window.innerWidth,
            buttonHeights: Array.from(
              node.querySelectorAll<HTMLElement>(".retry-review-actions .btn"),
            ).map((button) => Math.round(button.getBoundingClientRect().height)),
          };
        });
        expect(geometry, `${theme} ${width}`).toBeDefined();
        expect(geometry!.overflow, `${theme} ${width}`).toBeLessThanOrEqual(0);
        expect(geometry!.panelOverflow, `${theme} ${width}`).toBeLessThanOrEqual(0);
        expect(geometry!.left).toBeGreaterThanOrEqual(0);
        expect(geometry!.right).toBeLessThanOrEqual(geometry!.viewport + 1);
        if (width <= 760) {
          expect(
            geometry!.buttonHeights.every((height) => height >= 44),
            `${theme} ${width}`,
          ).toBe(true);
        }
      }
    }
    await page!.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await page!.setViewportSize({ width: 1280, height: 900 });
    expect(
      await page!.evaluate(() => document.activeElement?.textContent?.trim()),
    ).toBe("Cancel");
    const continueButton = panel.getByRole("button", {
      name: "Continue",
      exact: true,
    });
    expect(await continueButton.getAttribute("class")).toContain("primary");
    const retryButton = panel.getByRole("button", { name: /^Retry on / });
    await expect.poll(() => retryButton.isDisabled()).toBe(false);
    expect(await retryButton.getAttribute("class")).toContain("danger");

    await panel
      .getByRole("combobox", { name: "Retry model" })
      .selectOption({ label: "DeepSeek V4.1 Flash" });
    await expect
      .poll(() => panel.getByRole("button", { name: /^Retry on / }).innerText())
      .toContain("DeepSeek V4.1 Flash");

    await page!.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await expect
      .poll(() =>
        page!.evaluate(() => document.activeElement?.textContent?.trim()),
      )
      .toBe("Retry turn");

    await errorCard.getByRole("button", { name: "Retry turn" }).click();
    await panel.waitFor({ timeout: 5_000 });
    const confirm = panel.getByRole("button", {
      name: "Retry on DeepSeek V4.1 Flash",
    });
    await expect.poll(() => confirm.isDisabled()).toBe(false);
    await confirm.click();
    await expect.poll(() => retryPosts).toBeGreaterThan(0);
    await page!
      .getByText("Fake reply: Port the hub to Rust.")
      .waitFor({ timeout: 15_000 });
    await errorCard.waitFor({ state: "hidden", timeout: 15_000 });
    await panel.waitFor({ state: "hidden" });
  });

  it("blocks regenerate on a changed-file turn and offers Edit & fork", async () => {
    let retryPosts = 0;
    await page!.route(/\/api\/v1\/sessions\/[^/]+\/retry$/, async (route) => {
      retryPosts += 1;
      await route.continue();
    });

    await openSession("Fix auth race in gateway");
    const lastAnswer = page!.locator(".chat-message.assistant").last();
    const regenerate = lastAnswer.getByRole("button", { name: "Regenerate" });
    await regenerate.waitFor({ timeout: 15_000 });
    await regenerate.click();

    const panel = page!.locator(".retry-review");
    await panel.waitFor({ timeout: 5_000 });
    await expect
      .poll(() => panel.innerText())
      .toContain("Retry would restore 1 changed file");
    expect(await panel.innerText()).toContain("src/auth.ts");
    const retryButton = panel.getByRole("button", {
      name: /^Regenerate on /,
    });
    expect(await retryButton.isDisabled()).toBe(true);
    expect(retryPosts).toBe(0);

    await panel.getByRole("button", { name: "Edit & fork" }).click();
    await page!
      .locator(".chat-message.user .message-edit")
      .waitFor({ timeout: 5_000 });
    expect(retryPosts).toBe(0);
  });

  it("retries an Open WebUI branch as a new sibling without calling it a replacement", async () => {
    await openSession("Fake Open WebUI branches");
    const lastAnswer = page!.locator(".chat-message.assistant").last();
    const regenerate = lastAnswer.getByRole("button", { name: "Regenerate" });
    await regenerate.waitFor({ timeout: 15_000 });
    await regenerate.click();

    const panel = page!.locator(".retry-review");
    await panel.waitFor({ timeout: 5_000 });
    await expect
      .poll(() => panel.innerText())
      .toContain(
        "Adds a new answer. The current answer stays in the branch history.",
      );
    expect(await panel.innerText()).not.toContain("Replaces the current answer");
    const retryButton = panel.getByRole("button", {
      name: "Regenerate on Fake Model",
    });
    await expect.poll(() => retryButton.isDisabled()).toBe(false);
    expect(await retryButton.getAttribute("class")).toContain("primary");
    expect(await retryButton.getAttribute("class")).not.toContain("danger");
    await retryButton.click();
    await panel.waitFor({ state: "hidden", timeout: 15_000 });
    await page!
      .getByText("Fake Open WebUI reply: Continue alternative two.")
      .waitFor({ timeout: 15_000 });
    await expect
      .poll(() => page!.locator(".message-branch-count").last().innerText())
      .toContain("2 / 2");
    // The previous answer still exists on the other branch.
    await page!
      .locator(".message-branch")
      .last()
      .getByRole("button", { name: "Previous response" })
      .click();
    await page!.getByText("Answer two.").waitFor({ timeout: 15_000 });
  });
});
