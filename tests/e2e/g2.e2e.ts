import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
  type FakeProviderServer,
} from "@amoshydra/oktoso-testing";

/**
 * Drives the hosted G2 app through the same channel the Even host uses:
 * `rebuildPageContainer` for pages and menus, `evenHubEvent` for input. No
 * simulator binary and no real provider — the hub runs against fake providers
 * and the transcribe/send calls are intercepted per test.
 */

const HUB_PORT = 8798;
const TOKEN = "g2-e2e-token-long-enough";
const BASE_URL = `http://127.0.0.1:${HUB_PORT}`;

let providers: FakeProviderServer[] = [];
let root: string | undefined;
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
      // Still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The G2 E2E hub did not become healthy");
}

async function configureTranscription(): Promise<void> {
  const response = await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      transcription: {
        enabled: true,
        baseUrl: "http://127.0.0.1:9/v1",
        model: "test",
        timeoutMs: 5_000,
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Could not configure transcription: ${response.status}`);
  }
}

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

async function configureSpeech(
  baseUrl = "http://127.0.0.1:9/v1",
  format = "mp3",
): Promise<void> {
  const response = await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      speech: {
        enabled: true,
        baseUrl,
        model: "kokoro",
        voice: "af_heart",
        format,
        summarize: false,
        timeoutMs: 5_000,
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Could not configure speech: ${response.status}`);
  }
}

beforeAll(async () => {
  providers = await Promise.all([
    createFakeProviderServer({ kind: "opencode", port: 0 }),
    createFakeProviderServer({ kind: "openwebui", port: 0 }),
  ]);
  root = await mkdtemp(join(tmpdir(), "oktoso-g2-e2e-"));
  const configPath = join(root, "hub.config.json");
  await writeFile(
    configPath,
    JSON.stringify(
      {
        host: "127.0.0.1",
        port: HUB_PORT,
        token: TOKEN,
        dataDir: join(root, "data"),
        providers: [
          {
            id: "desktop-opencode",
            type: "opencode",
            name: "Desktop OpenCode",
            baseUrl: providers[0]!.url,
            auth: {
              kind: "basic",
              username: "opencode",
              password: "g2-password",
            },
            enabled: true,
          },
          {
            id: "openwebui",
            type: "openwebui",
            name: "Open WebUI",
            baseUrl: providers[1]!.url,
            auth: { kind: "bearer", token: "g2-token" },
            enabled: true,
          },
        ],
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );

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
  await configureTranscription();
  browser = await chromium.launch({ headless: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  hub?.kill("SIGTERM");
  await Promise.all(providers.map((provider) => provider.close()));
  if (root) await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  if (!browser) throw new Error("The G2 E2E browser is not ready");
  context = await browser.newContext({ serviceWorkers: "block" });
  page = await context.newPage();
  await page.addInitScript((token) => {
    localStorage.setItem("oktoso-even-g2-token", token);
  }, TOKEN);
  await page.addInitScript({
    content:
      "HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };",
  });
  await page.goto(`${BASE_URL}/apps/even-g2/`, { waitUntil: "domcontentloaded" });
  await previewMatches(/Inbox/);
  await installHostStub(page);
});

async function installHostStub(target: Page): Promise<void> {
  await target.evaluate(() => {
    const bridge = (window as any).EvenAppBridge;
    const test = ((window as any).__g2 = {
      pages: [] as any[],
      upgrades: [] as any[],
      shutdown: [] as number[],
      audioOpen: false as boolean | undefined,
    });
    const rebuild = bridge.rebuildPageContainer.bind(bridge);
    bridge.rebuildPageContainer = async (next: any) => {
      try {
        test.pages.push(next.toJson());
      } catch {
        // A malformed page is itself a failure worth surfacing later.
      }
      try {
        await rebuild(next);
      } catch {
        // No native host: painting is simulated by the app's preview.
      }
      return true;
    };
    bridge.textContainerUpgrade = async (next: any) => {
      try {
        const data = next.toJson();
        const page = test.pages.at(-1);
        const container = (page?.textObject ?? []).find(
          (text: any) => text.containerID === data.containerID,
        );
        if (container) container.content = data.content;
        test.upgrades.push(data);
      } catch {
        // The last painted page keeps its previous body.
      }
      return true;
    };
    bridge.shutDownPageContainer = async (exitMode?: number) => {
      test.shutdown.push(exitMode ?? 0);
      return true;
    };
    bridge.audioControl = async (open: boolean) => {
      test.audioOpen = open;
      return true;
    };
    (window as any).__g2.send = (detail: unknown) =>
      window.dispatchEvent(new CustomEvent("evenHubEvent", { detail }));
  });
}

afterEach(async () => {
  await context?.close();
  context = undefined;
  page = undefined;
});

function requirePage(): Page {
  if (!page) throw new Error("The G2 E2E page is not ready");
  return page;
}

async function preview(): Promise<string> {
  return requirePage().evaluate(
    () => document.querySelector("#glasses-preview")?.textContent ?? "",
  );
}

async function previewMatches(pattern: RegExp): Promise<string> {
  const target = requirePage();
  await target.waitForFunction(
    (source) => {
      const text = document.querySelector("#glasses-preview")?.textContent ?? "";
      return new RegExp(source).test(text);
    },
    pattern.source,
    { timeout: 10_000 },
  );
  return preview();
}

async function send(detail: unknown): Promise<void> {
  await requirePage().evaluate(
    (payload) => (window as any).__g2.send(payload),
    detail,
  );
  // Let the app's serialized event queue drain.
  await requirePage().waitForTimeout(150);
}

async function previewIndex(): Promise<number> {
  const text = await requirePage().locator("#preview-selection").innerText();
  const match = /Preview (\d+)\//.exec(text);
  return match ? Number(match[1]) - 1 : 0;
}

async function listScroll(index: number): Promise<void> {
  const current = await previewIndex();
  const delta = index - current;
  const eventType = delta > 0 ? 2 : 1;
  for (let step = 0; step < Math.abs(delta); step += 1) {
    await send({ textEvent: { eventType, eventSource: 0 } });
  }
}

async function listTap(index: number): Promise<void> {
  await listScroll(index);
  await send({ textEvent: { eventType: 0, eventSource: 0 } });
}

async function textTap(): Promise<void> {
  await send({ sysEvent: { eventSource: 0 } });
}

async function doubleTapOn(target: Page): Promise<void> {
  await target.evaluate(
    (detail) => (window as any).__g2.send(detail),
    { sysEvent: { eventType: 3, eventSource: 0 } },
  );
  await target.waitForTimeout(150);
}

async function doubleTap(): Promise<void> {
  await send({ sysEvent: { eventType: 3, eventSource: 0 } });
}

async function menuClick(itemID: number): Promise<void> {
  await send({ menuItemClickEvent: { itemID } });
}

async function lastPage(): Promise<any> {
  return requirePage().evaluate(() => (window as any).__g2.pages.at(-1));
}

async function menuLabels(): Promise<string[]> {
  const page = await lastPage();
  return (page?.menuObject?.menuItems ?? []).map(
    (item: { itemName?: string }) => item.itemName ?? "",
  );
}

async function listLabels(): Promise<string[]> {
  return requirePage().$$eval(
    "#glass-preview-list .glass-preview-item",
    (items) => items.map((item) => item.textContent ?? ""),
  );
}

async function tapRowMatching(pattern: RegExp): Promise<void> {
  const labels = await listLabels();
  const index = labels.findIndex((label) => pattern.test(label));
  if (index < 0) {
    throw new Error(`No row matches ${pattern}: ${labels.join(" | ")}`);
  }
  await listTap(index);
}

async function mockNoPendingQuestion(target: Page): Promise<void> {
  await target.route("**/api/v1/questions**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], failed: [] }),
    });
  });
  await target.route("**/api/v1/sessions/*/question", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: null }),
    });
  });
}

async function mockPendingQuestion(
  target: Page,
  ref: string,
  text: string,
): Promise<void> {
  const messageId = `msg_e2e_q_${ref.split(":").at(-1)}`;
  const revision = `${messageId}:1`;
  const summary = {
    sessionRef: ref,
    messageId,
    revision,
    askedAt: 1,
    questionCount: 1,
    text,
  };
  const prompt = {
    sessionRef: ref,
    messageId,
    revision,
    askedAt: 1,
    generatedAt: 1,
    questions: [
      {
        id: `${messageId}:q0`,
        text,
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
  await target.route("**/api/v1/questions**", async (route) => {
    const refs = new URL(route.request().url())
      .searchParams.getAll("ref")
      .flatMap((value) => value.split(","))
      .map((value) => value.trim());
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: refs.includes(ref) ? [summary] : [],
        failed: [],
      }),
    });
  });
  await target.route("**/api/v1/sessions/*/question", async (route) => {
    const segments = new URL(route.request().url()).pathname.split("/");
    const requested = decodeURIComponent(segments[4] ?? "");
    if (requested !== ref) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: prompt }),
    });
  });
}

async function openSession(title: RegExp): Promise<void> {
  await listTap(1);
  await previewMatches(/RECENT/);
  await tapRowMatching(title);
  // The title also appears on the Recent row; the chat is the screen that
  // offers the reply action.
  await previewMatches(/Tap reply|\? Answer/);
}

async function openFirstSession(): Promise<void> {
  await openSession(/Fix auth race/);
}

/** Older fixtures sit past the first Recent page. */
async function openAncientSession(title: RegExp): Promise<void> {
  await listTap(1);
  await previewMatches(/RECENT/);
  for (let page = 0; page < 4; page += 1) {
    const labels = await listLabels();
    if (labels.some((label) => title.test(label))) break;
    const more = labels.findIndex((label) => /More sessions/.test(label));
    if (more < 0) {
      throw new Error(`No row matches ${title}: ${labels.join(" | ")}`);
    }
    await listTap(more);
    await requirePage().waitForTimeout(200);
  }
  await tapRowMatching(title);
  await previewMatches(/Tap reply|\? Answer/);
}

describe("G2 hosted app", () => {
  it("keeps the glasses control below the phone keyboard", async () => {
    const current = requirePage();
    const control = current.locator("#glasses-control");
    await expect(control.isVisible()).resolves.toBe(true);
    const layout = await current.evaluate(() => {
      const composer = document.querySelector("#phone-composer");
      const panel = document.querySelector("#glasses-control");
      const developer = document.querySelector("#developer-panel");
      const preview = document.querySelector("#glasses-preview");
      const buttons = [
        ...document.querySelectorAll(
          "#glasses-control .preview-controls button",
        ),
      ];
      return {
        belowComposer: Boolean(
          composer &&
            panel &&
            composer.compareDocumentPosition(panel) &
              Node.DOCUMENT_POSITION_FOLLOWING,
        ),
        previewInDeveloper: Boolean(
          developer && preview && developer.contains(preview),
        ),
        heights: buttons.map((button) => button.getBoundingClientRect().height),
      };
    });
    expect(layout.belowComposer).toBe(true);
    expect(layout.previewInDeveloper).toBe(false);
    expect(layout.heights).toHaveLength(5);
    expect(layout.heights.every((height) => height >= 44)).toBe(true);
    await expect(
      current.locator("#glasses-control-status").innerText(),
    ).resolves.toContain("connected");

    const before = await current.locator("#glasses-preview").boundingBox();
    expect(before).not.toBeNull();
    expect(Math.abs(before!.width / before!.height - 2)).toBeLessThan(0.06);
    await current
      .locator("#glass-preview-list .glass-preview-item", {
        hasText: "Recent sessions",
      })
      .click();
    await previewMatches(/RECENT/);
    const after = await current.locator("#glasses-preview").boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.height - before!.height)).toBeLessThan(1);

    const box = await current.locator("#glasses-preview").boundingBox();
    expect(box).not.toBeNull();
    await current.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await current.mouse.down();
    await current.mouse.move(
      box!.x + box!.width / 2,
      box!.y + box!.height / 2 - 40,
      { steps: 4 },
    );
    await current.mouse.up();
    await expect
      .poll(() => current.locator("#preview-selection").innerText(), {
        timeout: 15_000,
      })
      .toContain("2/");
    const mirrored = await lastPage();
    const mirroredText = (mirrored.textObject ?? [])
      .map((text: { content?: string }) => text.content ?? "")
      .join("\n");
    expect(mirroredText).toContain("›");
    expect(mirrored.listObject?.length ?? 0).toBe(0);
    const captures = (mirrored.textObject ?? []).filter(
      (text: { isEventCapture?: number }) => text.isEventCapture === 1,
    );
    expect(captures).toHaveLength(1);
    expect(captures[0]?.containerName).toBe("capture");
    expect(captures[0]?.content).toBe(" ");
    expect(
      (mirrored.textObject ?? []).find(
        (text: { containerName?: string }) =>
          text.containerName === "body",
      )?.isEventCapture,
    ).toBe(0);

    await current.locator("#glass-preview-header").dblclick();
    await previewMatches(/OKTOSO/);

    await current
      .getByRole("button", { name: "Expand glasses preview" })
      .click();
    await expect(
      current
        .locator("#glasses-control")
        .evaluate((element) => element.classList.contains("is-expanded")),
    ).resolves.toBe(true);
    await expect(
      current
        .locator("body")
        .evaluate((element) => element.classList.contains("glasses-expanded")),
    ).resolves.toBe(true);
    await current
      .getByRole("button", { name: "Close expanded preview" })
      .click();
    await expect(
      current
        .locator("#glasses-control")
        .evaluate((element) => element.classList.contains("is-expanded")),
    ).resolves.toBe(false);

    await current
      .getByRole("button", { name: "Expand glasses preview" })
      .click();
    await current.keyboard.press("Escape");
    await expect(
      current
        .locator("#glasses-control")
        .evaluate((element) => element.classList.contains("is-expanded")),
    ).resolves.toBe(false);
  });

  it("follows a text swipe from the glasses", async () => {
    await expect
      .poll(() => requirePage().locator("#preview-selection").innerText(), {
        timeout: 15_000,
      })
      .toContain("1/");
    await send({
      textEvent: {
        eventType: 2,
        eventSource: 0,
      },
    });
    await expect
      .poll(() => requirePage().locator("#preview-selection").innerText(), {
        timeout: 15_000,
      })
      .toContain("2/");
    await send({
      sysEvent: {
        eventType: 2,
      },
    });
    await expect
      .poll(() => requirePage().locator("#preview-selection").innerText(), {
        timeout: 15_000,
      })
      .toContain("3/");
    const upgrade = await requirePage().evaluate(
      () => (window as any).__g2.upgrades.at(-1),
    );
    expect(String(upgrade?.content ?? "")).toContain("›");
  });

  it("keeps the mirrored list window fixed while the cursor moves", async () => {
    const current = requirePage();
    await listTap(1);
    await previewMatches(/RECENT/);
    await doubleTap();
    await previewMatches(/Inbox/);
    const labels = await listLabels();
    const symbols = labels.findIndex((label) => /Symbols/.test(label));
    if (symbols < 0) {
      throw new Error(`No Symbols row: ${labels.join(" | ")}`);
    }
    await listTap(symbols);
    await previewMatches(/SYMBOLS/);

    const firstBodyLine = async (): Promise<string> => {
      const page = await lastPage();
      const body = (page.textObject ?? []).find(
        (text: { containerName?: string }) => text.containerName === "body",
      );
      return String(body?.content ?? "").split("\n")[0] ?? "";
    };

    await current.locator("#sim-down").click();
    await current.waitForTimeout(250);
    const baseline = await firstBodyLine();
    expect(baseline.length).toBeGreaterThan(0);
    for (let step = 0; step < 3; step += 1) {
      await current.locator("#sim-down").click();
      await current.waitForTimeout(120);
    }
    expect(await firstBodyLine()).toBe(baseline);
  });

  it("boots to Home and navigates through the empty Inbox", async () => {
    const home = await preview();
    expect(home).toContain("Inbox");
    expect(home).toContain("Recent sessions");

    await listTap(0);
    const inbox = await previewMatches(/No session open|ATTENTION/);
    if (inbox.includes("No session open")) {
      // The empty Inbox is one line with no header or footer.
      expect(inbox.trim().split("\n")).toHaveLength(1);
    }

    await doubleTap();
    await previewMatches(/Recent sessions/);
  });

  it("asks the host to show the exit dialog on Back from Home", async () => {
    await previewMatches(/Inbox/);
    await doubleTap();
    await expect
      .poll(() => requirePage().evaluate(() => (window as any).__g2.shutdown))
      .toEqual([1]);
  });

  it("repaints the current screen after a foreground round trip", async () => {
    const before = await requirePage().evaluate(
      () => (window as any).__g2.pages.length,
    );
    await send({ sysEvent: { eventType: 5, eventSource: 0 } });
    await send({ sysEvent: { eventType: 4, eventSource: 0 } });
    await expect
      .poll(() =>
        requirePage().evaluate(() => (window as any).__g2.pages.length),
      )
      .toBeGreaterThan(before);
    await previewMatches(/Inbox/);
  });

  it("returns to the plugin loader from Home after a loader launch", async () => {
    const current = await context!.newPage();
    await current.addInitScript((token) => {
      localStorage.setItem("oktoso-even-g2-token", token);
    }, TOKEN);
    await current.addInitScript(() => {
      const calls = { create: 0, rebuild: 0 };
      (window as any).__g2Boot = calls;
      let value: any;
      Object.defineProperty(window, "EvenAppBridge", {
        configurable: true,
        get: () => value,
        set: (next: any) => {
          value = next;
          next.createStartUpPageContainer = async () => {
            calls.create += 1;
            return 0;
          };
          next.rebuildPageContainer = async () => {
            calls.rebuild += 1;
            return true;
          };
          next.textContainerUpgrade = async () => true;
          next.audioControl = async () => true;
        },
      });
    });
    await current.goto(`${BASE_URL}/api/v1/health`);
    await current.goto(`${BASE_URL}/apps/even-g2/?even_loader=1`, {
      waitUntil: "domcontentloaded",
    });
    await expect
      .poll(
        () =>
          current.evaluate(
            () => document.querySelector("#glasses-preview")?.textContent ?? "",
          ),
        { timeout: 15_000 },
      )
      .toContain("Inbox");
    const launched = await current.evaluate(() => ({
      href: location.href,
      flag: sessionStorage.getItem("even_loader_opened_from_loader"),
      boot: (window as any).__g2Boot as { create: number; rebuild: number },
      backButtonVisible: !(
        document.getElementById("back-to-loader") as HTMLButtonElement
      ).hidden,
    }));
    expect(new URL(launched.href).searchParams.has("even_loader")).toBe(false);
    expect(launched.flag).toBe("1");
    expect(launched.boot.create).toBe(0);
    expect(launched.boot.rebuild).toBeGreaterThan(0);
    expect(launched.backButtonVisible).toBe(true);

    await installHostStub(current);
    await doubleTapOn(current);
    await current.waitForURL(`${BASE_URL}/api/v1/health`);
    await current.close();
  });

  it("lists provider sessions on Recent", async () => {
    await listTap(1);
    const recent = await previewMatches(/RECENT/);
    expect(recent).toContain("Fix auth race in gateway");
    await doubleTap();
  });

  it("hides a session section from Recent and the phone reply picker", async () => {
    const current = requirePage();
    const scheduled = {
      ref: "scheduled-provider:ses_cron",
      providerID: "scheduled-provider",
      nativeID: "ses_cron",
      title: "Scheduled digest",
      origin: "cron",
      readOnly: true,
      status: "idle",
      unread: false,
      updatedAt: Date.now(),
      createdAt: Date.now(),
    };
    await current.route("**/api/v1/sessions?*", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (Array.isArray(body.data)) {
        body.data = [
          scheduled,
          ...body.data.filter(
            (session: { ref?: string }) => session.ref !== scheduled.ref,
          ),
        ];
      }
      await route.fulfill({ response, json: body });
    });

    await current.locator("#phone-refresh").click();
    await current.locator("#session-filter summary").click();
    const cron = current.getByRole("checkbox", {
      name: /Show Cron · scheduled-provider in Recent sessions/,
    });
    await expect.poll(() => cron.isVisible()).toBe(true);
    await expect.poll(() => cron.isChecked()).toBe(true);
    await expect
      .poll(() =>
        current
          .locator("#phone-session-select option", { hasText: "Scheduled digest" })
          .count(),
      )
      .toBe(1);

    await cron.uncheck();
    await expect
      .poll(() => current.locator("#session-filter-summary").innerText())
      .toBe("Session filter · 1 hidden");
    await expect
      .poll(() =>
        current
          .locator("#phone-session-select option", { hasText: "Scheduled digest" })
          .count(),
      )
      .toBe(0);
    expect(
      await current.evaluate(() =>
        localStorage.getItem("oktoso-even-g2-hidden-sections"),
      ),
    ).toContain("scheduled-provider:Cron");

    await current
      .locator("#glass-preview-list .glass-preview-item", {
        hasText: "Recent sessions",
      })
      .click();
    const recent = await previewMatches(/RECENT/);
    expect(recent).toContain("Fix auth race in gateway");
    expect(recent).not.toContain("Scheduled digest");
    expect(recent).toContain("1 hidden");

    await doubleTap();
    await previewMatches(/Recent sessions/);
    await current.locator("#session-filter-reset").click();
    await expect
      .poll(() => current.locator("#session-filter-summary").innerText())
      .toBe("Session filter");
    await expect
      .poll(() =>
        current
          .locator("#phone-session-select option", { hasText: "Scheduled digest" })
          .count(),
      )
      .toBe(1);

    await current
      .locator("#glass-preview-list .glass-preview-item", {
        hasText: "Recent sessions",
      })
      .click();
    await previewMatches(/RECENT/);
    await expect.poll(preview).toContain("Scheduled digest");
  });

  it("pages past a hidden section without spending Recent slots", async () => {
    const current = requirePage();
    const now = Date.now();
    const scheduled = Array.from({ length: 25 }, (_, index) => ({
      ref: `scheduled-provider:ses_${index}`,
      providerID: "scheduled-provider",
      nativeID: `ses_${index}`,
      title: `Scheduled job ${index}`,
      origin: "cron",
      readOnly: true,
      status: "idle",
      unread: false,
      updatedAt: now - index,
      createdAt: now - index,
    }));
    const visible = {
      ref: "desktop-opencode:ses_visible",
      providerID: "desktop-opencode",
      nativeID: "ses_visible",
      title: "Visible work session",
      project: "agent-hub",
      status: "idle",
      unread: false,
      updatedAt: now - 30_000,
      createdAt: now - 30_000,
    };
    await current.route("**/api/v1/sessions?*", async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor");
      const body =
        cursor === "older-page"
          ? { data: [visible], cursor: { next: null, previous: null } }
          : {
              data: scheduled,
              cursor: { next: "older-page", previous: null },
            };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    });

    await current.locator("#phone-refresh").click();
    await current.locator("#session-filter summary").click();
    const cron = current.getByRole("checkbox", {
      name: /Show Cron · scheduled-provider in Recent sessions/,
    });
    await expect.poll(() => cron.isVisible()).toBe(true);
    await expect
      .poll(() => current.locator("#session-filter .section-filter-meta").innerText())
      .toContain("25 sessions");
    await cron.uncheck();

    await current
      .locator("#glass-preview-list .glass-preview-item", {
        hasText: "Recent sessions",
      })
      .click();
    const recent = await previewMatches(/Visible work session/);
    expect(recent).not.toContain("Scheduled job");
    expect(recent).toContain("1 hidden");
  });

  it("always declares Stop in the chat menu", async () => {
    await openFirstSession();
    const labels = await menuLabels();
    expect(labels[0]).toBe("Stop agent");
    expect(labels).toContain("Scroll to the bottom");
    expect(labels).toContain("Reload app");
  });

  it("declares Reload app in the menu on every screen", async () => {
    await listTap(1);
    await previewMatches(/RECENT/);
    expect(await menuLabels()).toEqual(["Reload app"]);
    await doubleTap();
    await previewMatches(/OKTOSO/);
    expect(await menuLabels()).toEqual(["Reload app"]);
  });

  it("offers read-aloud when the hub has a speech endpoint", async () => {
    await configureSpeech();
    await openFirstSession();
    await expect.poll(menuLabels).toContain("Read from here");
  });

  it("reports no assistant reply in view on the chat and phone", async () => {
    await configureSpeech();
    const current = requirePage();
    await current.route("**/api/v1/sessions/*/glass-transcript*", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: Array<Record<string, unknown>>;
      };
      const firstRef = body.data[0]?.sessionRef;
      const sessionRef =
        typeof firstRef === "string"
          ? firstRef
          : "desktop-opencode:ses_auth";
      body.data = [
        {
          id: "msg_e2e_user_only",
          sessionRef,
          role: "user",
          createdAt: Date.now(),
          parts: [{ type: "text", text: "Only my own message is visible" }],
        },
      ];
      await route.fulfill({ response, json: body });
    });

    await openFirstSession();
    const chat = await previewMatches(/Only my own message is visible/);
    expect(chat).not.toContain("ASSISTANT");
    await expect.poll(menuLabels).toContain("Read from here");
    await menuClick(3);
    await expect
      .poll(() => current.locator("#phone-status").innerText())
      .toBe("No assistant reply in view.");
    await expect
      .poll(() => current.locator("#glass-preview-footer").innerText())
      .toContain("No assistant reply in view.");
  });

  it("starts and stops phone playback from the glasses menu", async () => {
    const wav = silentWav();
    const speechServer: Server = createServer((request, response) => {
      if (!request.url?.endsWith("/audio/speech")) {
        response.writeHead(404).end();
        return;
      }
      request.resume();
      request.on("end", () => {
        response.writeHead(200, { "Content-Type": "audio/wav" });
        response.end(wav);
      });
    });
    await new Promise<void>((resolve) => {
      speechServer.listen(0, "127.0.0.1", resolve);
    });
    const port = (speechServer.address() as AddressInfo).port;
    try {
      await configureSpeech(`http://127.0.0.1:${port}/v1`, "wav");
      await openFirstSession();
      await expect.poll(menuLabels).toContain("Read from here");

      // The phone preview can show the same context menu and trigger it.
      await page!.locator("#sim-menu").click();
      const phoneMenu = page!.locator("#preview-menu");
      await expect.poll(() => phoneMenu.isVisible()).toBe(true);
      expect(
        await page!.locator("#preview-menu-items .preview-menu-item").allInnerTexts(),
      ).toEqual([
        "Stop agent",
        "Scroll to the bottom",
        "Read from here",
        "View image",
        "Reload app",
      ]);
      await phoneMenu.getByRole("button", { name: "Read from here" }).click();
      await expect.poll(() => phoneMenu.isVisible()).toBe(false);
      await expect
        .poll(menuLabels, { timeout: 15_000 })
        .toContain("Stop reading");
      await menuClick(3);
      await expect.poll(menuLabels).toContain("Read from here");
    } finally {
      await new Promise<void>((resolve) =>
        speechServer.close(() => resolve()),
      );
    }
  });

  it("starts phone audio before the formatter finishes", async () => {
    const wav = silentWav();
    let speechCalls = 0;
    let firstSpeechBody = "";
    const speechServer: Server = createServer((request, response) => {
      if (!request.url?.endsWith("/audio/speech")) {
        response.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        speechCalls += 1;
        if (speechCalls === 1) {
          firstSpeechBody = Buffer.concat(chunks).toString("utf8");
        }
        response.writeHead(200, { "Content-Type": "audio/wav" });
        response.end(wav);
      });
    });
    await new Promise<void>((resolve) => {
      speechServer.listen(0, "127.0.0.1", resolve);
    });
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

          const deadline = Date.now() + 5_000;
          while (speechCalls === 0 && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          if (speechCalls === 0) {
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
    const speechPort = (speechServer.address() as AddressInfo).port;
    const settings = await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: `http://127.0.0.1:${speechPort}/v1`,
          model: "kokoro",
          voice: "af_heart",
          format: "wav",
          summarize: true,
          alwaysSummarize: true,
          timeoutMs: 5_000,
          formatter: {
            baseUrl: `http://127.0.0.1:${formatterPort}/v1`,
            model: "formatter",
            timeoutMs: 5_000,
          },
        },
      }),
    });
    expect(settings.ok).toBe(true);
    try {
      await openFirstSession();
      await expect.poll(menuLabels).toContain("Read from here");
      await menuClick(3);
      await expect
        .poll(menuLabels, { timeout: 15_000 })
        .toContain("Stop reading");
      await expect
        .poll(
          () => requirePage().locator("#phone-status").innerText(),
          { timeout: 15_000 },
        )
        .toContain("Reading aloud");
      expect(streamCalls).toBe(1);
      await expect.poll(() => formatterFinished).toBe(true);
      expect(firstSpeechBody).toContain(
        "The migration is approved and Maya owns the change",
      );
      await menuClick(3);
      await expect.poll(menuLabels).toContain("Read from here");
    } finally {
      await new Promise<void>((resolve) =>
        speechServer.close(() => resolve()),
      );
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

  it("retries formatting from the reading menu", async () => {
    const wav = silentWav();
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
                    "The index now reconciles after the formatting retry. ",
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
    const speechServer = createServer((request, response) => {
      if (!request.url?.endsWith("/audio/speech")) {
        response.writeHead(404).end();
        return;
      }
      request.resume();
      request.on("end", () => {
        response.writeHead(200, { "Content-Type": "audio/wav" });
        response.end(wav);
      });
    });
    await new Promise<void>((resolve) => {
      speechServer.listen(0, "127.0.0.1", resolve);
    });
    const speechPort = (speechServer.address() as AddressInfo).port;
    const settings = await fetch(`${BASE_URL}/api/v1/settings/assistant`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: `http://127.0.0.1:${speechPort}/v1`,
          model: "kokoro",
          voice: "af_heart",
          format: "wav",
          summarize: true,
          alwaysSummarize: true,
          timeoutMs: 5_000,
          formatter: {
            baseUrl: `http://127.0.0.1:${formatterPort}/v1`,
            model: "formatter",
            timeoutMs: 5_000,
          },
        },
      }),
    });
    expect(settings.ok).toBe(true);
    try {
      await openFirstSession();
      await expect.poll(menuLabels).toContain("Read from here");
      await menuClick(3);
      await expect
        .poll(menuLabels, { timeout: 15_000 })
        .toContain("Retry formatting");
      expect(formatterCalls).toBe(1);

      // Stop first, then retry the last fallback reply from the idle chat.
      await menuClick(3);
      await expect.poll(menuLabels).toContain("Read from here");
      await expect.poll(menuLabels).toContain("Retry formatting");

      await menuClick(4);
      await expect
        .poll(() => formatterCalls, { timeout: 15_000 })
        .toBe(2);
      await expect
        .poll(menuLabels, { timeout: 15_000 })
        .not.toContain("Retry formatting");
      await expect
        .poll(
          () => requirePage().locator("#phone-status").innerText(),
          { timeout: 15_000 },
        )
        .toContain("Reading aloud");
      expect(await menuLabels()).toContain("Stop reading");
      await menuClick(3);
      await expect.poll(menuLabels).toContain("Read from here");
    } finally {
      await new Promise<void>((resolve) => formatter.close(() => resolve()));
      await new Promise<void>((resolve) =>
        speechServer.close(() => resolve()),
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

  it("omits Hermes tool output and shows a compact synthetic notice", async () => {
    const current = requirePage();
    await current.route("**/api/v1/sessions/*/glass-transcript*", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { data: unknown[] };
      const now = Date.now();
      body.data.unshift(
        {
          id: "msg_e2e_synthetic",
          sessionRef: "desktop-opencode:ses_auth",
          role: "system",
          createdAt: now + 2,
          parts: [
            {
              type: "synthetic",
              description: "Handoff reply from other",
              text: "synthetic notice body",
              metadata: { handoffID: "hnd_e2e", autoApproved: true },
            },
          ],
        },
        {
          id: "msg_e2e_tool",
          sessionRef: "desktop-opencode:ses_auth",
          role: "tool",
          createdAt: now + 1,
          parts: [
            {
              type: "text",
              text: "huge tool output that should never reach the glass",
            },
          ],
        },
      );
      await route.fulfill({ response, json: body });
    });

    await openFirstSession();
    const chat = await previewMatches(/RELAY · Handoff reply from other/);
    expect(chat).not.toContain("TOOL");
    expect(chat).not.toContain("huge tool output");
    expect(chat).not.toContain("synthetic notice body");
  });

  it("loads the glass transcript projection instead of scanning raw messages", async () => {
    const current = requirePage();
    let rawGetRequests = 0;
    await current.route("**/api/v1/sessions/*/messages?*", async (route) => {
      if (route.request().method() === "GET") rawGetRequests += 1;
      await route.continue();
    });
    await current.route("**/api/v1/sessions/*/glass-transcript*", async (route) => {
      const url = new URL(route.request().url());
      const ref = decodeURIComponent(url.pathname.split("/")[4] ?? "");
      const now = Date.now();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "msg_projected_user",
              sessionRef: ref,
              role: "user",
              createdAt: now - 2,
              parts: [{ type: "text", text: "Show the readable message." }],
            },
            {
              id: "msg_projected_assistant",
              sessionRef: ref,
              role: "assistant",
              createdAt: now - 1,
              parts: [
                { type: "text", text: "Found after a long activity tail." },
              ],
            },
          ],
          cursor: { next: null, previous: null },
        }),
      });
    });

    await openFirstSession();
    const chat = await previewMatches(/Found after a long activity tail\./);
    expect(chat).toContain("Show the readable message.");
    expect(chat).not.toContain("No readable text");
    expect(rawGetRequests).toBe(0);
  });

  it("stops from the menu and returns to the chat", async () => {
    await openFirstSession();
    let interrupts = 0;
    await requirePage().route("**/api/v1/sessions/*/interrupt", async (route) => {
      interrupts += 1;
      await route.fulfill({ status: 204, body: "" });
    });

    await menuClick(1);
    const confirm = await previewMatches(/STOP AGENT/);
    expect(confirm).toContain("Stop the agent's current turn?");

    await listTap(0);
    const chat = await previewMatches(/Fix auth race/);
    expect(chat).not.toContain("STOP AGENT");
    expect(interrupts).toBe(1);
  });

  it("dictates, reviews, and sends a voice reply", async () => {
    // No provider-native pending question: the chat tap opens replies.
    await mockNoPendingQuestion(requirePage());
    await openSession(/Refactor session index/);
    await previewMatches(/Tap reply/);
    await textTap();
    const reply = await previewMatches(/REPLY/);
    expect(reply).toContain("Voice reply");

    await listTap(0);
    await previewMatches(/Listening/);
    expect(await requirePage().evaluate(() => (window as any).__g2.audioOpen)).toBe(
      true,
    );

    for (let frame = 0; frame < 4; frame += 1) {
      await send({ audioEvent: { audioPcm: new Uint8Array(3200) } });
    }

    let sentText = "";
    await requirePage().route("**/api/v1/transcribe", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { text: "Ship it.", model: "test" } }),
      });
    });
    await requirePage().route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sentText = route.request().postDataJSON()?.text ?? "";
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    // The tap guard ignores input for a moment after the voice screen opens.
    await requirePage().waitForTimeout(1_000);
    await textTap();
    // The intercepted transcription is instant, so Transcribing is a single
    // frame; assert the outcome that matters.
    await previewMatches(/Ship it\./);
    expect(await listLabels()).toEqual(["Send"]);

    // The result screen also guards against the stop tap acting twice.
    await requirePage().waitForTimeout(1_000);
    await listTap(0);
    await previewMatches(/Refactor session index/);
    expect(sentText).toBe("Ship it.");
    expect(
      await requirePage().evaluate(() => (window as any).__g2.audioOpen),
    ).toBe(false);
  });

  it("keeps the voice transcript editable on the phone by default", async () => {
    await mockNoPendingQuestion(requirePage());
    await openSession(/Refactor session index/);
    await previewMatches(/Tap reply/);
    await textTap();
    await previewMatches(/REPLY/);

    await listTap(0);
    await previewMatches(/Listening/);
    for (let frame = 0; frame < 4; frame += 1) {
      await send({ audioEvent: { audioPcm: new Uint8Array(3200) } });
    }

    await requirePage().route("**/api/v1/transcribe", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { text: "Ship it.", model: "test" } }),
      });
    });

    await requirePage().waitForTimeout(1_000);
    await textTap();
    await previewMatches(/Ship it\./);
    // No "Edit on phone" row: the phone composer already holds the transcript.
    expect(await listLabels()).toEqual(["Send"]);
    expect(
      await requirePage().evaluate(() => {
        const text = document.querySelector("#phone-text") as HTMLTextAreaElement;
        return { value: text?.value, disabled: text?.disabled };
      }),
    ).toEqual({ value: "Ship it.", disabled: false });

    // Leave without sending; the composer keeps the transcript.
    await requirePage().waitForTimeout(1_000);
    await doubleTap();
    await previewMatches(/REPLY/);
  });

  it("opens a question from Inbox directly on ANSWER and sends in one tap", async () => {
    const target = requirePage();
    const ref = "desktop-opencode:ses_index";
    await target.route("**/api/v1/snapshot", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          health: { ok: true, version: "test", pid: 1, uptimeMs: 1, startedAt: 1, eventSeq: 1 },
          attention: {
            data: [
              {
                id: "desktop-opencode:form:ses_index:frm_1",
                sessionRef: ref,
                type: "question",
                priority: "blocking",
                title: "Refactor session index",
                summary: "Ship the release?",
                createdAt: 1,
                actions: [
                  { id: "answer", label: "Submit answer", style: "primary" },
                  { id: "dismiss", label: "Cancel request", style: "danger" },
                ],
                fields: [
                  {
                    id: "q0",
                    label: "Release",
                    type: "select",
                    required: true,
                    options: [{ value: "yes", label: "Ship it" }],
                  },
                ],
              },
            ],
          },
          approvals: { data: [] },
        }),
      });
    });
    await target.route("**/api/v1/sessions/*/question", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            sessionRef: ref,
            messageId: "msg_form",
            revision: "msg_form:1",
            askedAt: 1,
            generatedAt: 1,
            attentionID: "desktop-opencode:form:ses_index:frm_1",
            questions: [
              {
                id: "msg_form:q0",
                text: "Ship the release?",
                kind: "choice",
                choices: [
                  {
                    id: "yes",
                    label: "Ship it",
                    text: "Ship it",
                    kind: "choice",
                    source: "explicit",
                  },
                  {
                    id: "no",
                    label: "Wait",
                    text: "Wait",
                    kind: "choice",
                    source: "explicit",
                  },
                ],
                allowsFreeText: true,
                allowsVoice: false,
                multiSelect: false,
                risk: "normal",
                confidence: "high",
                source: "explicit",
              },
            ],
          },
        }),
      });
    });
    let sent: { text?: string; answer?: { questionId?: string } } = {};
    await target.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sent = route.request().postDataJSON() ?? {};
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await listTap(0);
    await expect
      .poll(async () => (await listLabels()).join("|"))
      .toBe("? Refactor session index");
    await listTap(0);
    await previewMatches(/ANSWER/);
    expect((await listLabels()).slice(0, 2)).toEqual(["1 Ship it", "2 Wait"]);

    await tapRowMatching(/^1 Ship it$/);
    await previewMatches(/SENT/);
    expect(sent.text).toBe("Ship it");
    expect(sent.answer?.questionId).toBe("msg_form:q0");
  });

  it("keeps a cancelled form in the phone needs list", async () => {
    const form = requirePage().locator("#phone-form-panel");
    const needs = requirePage().locator("#phone-needs-panel");
    await expect.poll(() => form.isVisible()).toBe(true);
    // A single active form does not need the list.
    await expect.poll(() => needs.isVisible()).toBe(false);

    await requirePage().locator("#phone-form-cancel").click();
    await expect.poll(() => form.isVisible()).toBe(false);
    await expect.poll(() => needs.isVisible()).toBe(true);
    await expect(
      requirePage().locator("#phone-needs-count").innerText(),
    ).resolves.toContain("1 open");

    await requirePage().locator("#phone-needs-list button").first().click();
    await expect.poll(() => form.isVisible()).toBe(true);
  });

  it("surfaces an attention form on the phone without glass navigation", async () => {
    const form = requirePage().locator("#phone-form-panel");
    await expect.poll(() => form.isVisible()).toBe(true);
    await expect(
      requirePage().locator("#phone-form-summary").innerText(),
    ).resolves.toContain("Choose the next model");

    const field = requirePage().locator("#phone-form-field-0");
    await field.selectOption("claude-sonnet");

    // A glass Back must not hide the phone form or drop its draft.
    await listTap(0);
    await previewMatches(/ATTENTION|No session open/);
    await doubleTap();
    await previewMatches(/Recent sessions/);
    await expect.poll(() => form.isVisible()).toBe(true);
    expect(await field.inputValue()).toBe("claude-sonnet");

    // Opening a chat is also glass-local; the phone form and draft stay put.
    await listTap(1);
    await previewMatches(/RECENT/);
    await tapRowMatching(/Fix auth race/);
    await previewMatches(/Tap reply|\? Answer/);
    await expect.poll(() => form.isVisible()).toBe(true);
    await doubleTap();
    await doubleTap();
    await previewMatches(/Recent sessions/);
    expect(await field.inputValue()).toBe("claude-sonnet");

    let answered = false;
    await requirePage().route(
      "**/api/v1/attention/*/actions/answer",
      async (route) => {
        answered = true;
        await route.continue();
      },
    );

    await requirePage().locator("#phone-form-submit").click();
    await expect.poll(() => form.isVisible()).toBe(false);
    await expect.poll(() => answered).toBe(true);
    // The submit came from the phone; the glasses stay on Home.
    const glass = await preview();
    expect(glass).toContain("OKTOSO");
    expect(glass).toContain("Inbox");
  });

  it("shows a pending question on the phone while the glasses are on Home", async () => {
    const target = requirePage();
    const summary = {
      sessionRef: "desktop-opencode:ses_index",
      messageId: "msg_free",
      revision: "msg_free:1",
      askedAt: 1,
      questionCount: 1,
      text: "Which branch should I target?",
    };
    await target.route("**/api/v1/questions**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [summary], failed: [] }),
      });
    });
    await target.route("**/api/v1/sessions/*/question", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            sessionRef: "desktop-opencode:ses_index",
            messageId: "msg_free",
            revision: "msg_free:1",
            askedAt: 1,
            generatedAt: 1,
            questions: [
              {
                id: "msg_free:q0",
                text: "Which branch should I target?",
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
          },
        }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await doubleTap();
    await previewMatches(/RECENT/);
    await doubleTap();
    await previewMatches(/Recent sessions/);

    const card = target.locator("#phone-question-panel");
    await expect.poll(() => card.isVisible()).toBe(true);
    await expect(
      target.locator("#phone-question-text").innerText(),
    ).resolves.toContain("Which branch should I target?");
  });

  it("answers a phone question without moving the glasses", async () => {
    const target = requirePage();
    const summary = {
      sessionRef: "desktop-opencode:ses_index",
      messageId: "msg_pick",
      revision: "msg_pick:1",
      askedAt: 1,
      questionCount: 1,
      text: "Ship the release?",
    };
    const prompt = {
      sessionRef: "desktop-opencode:ses_index",
      messageId: "msg_pick",
      revision: "msg_pick:1",
      askedAt: 1,
      generatedAt: 1,
      questions: [
        {
          id: "msg_pick:q0",
          text: "Ship the release?",
          kind: "choice",
          choices: [
            {
              id: "yes",
              label: "Yes",
              text: "Yes",
              kind: "boolean",
              source: "explicit",
            },
            {
              id: "no",
              label: "No",
              text: "No",
              kind: "boolean",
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
      ],
    };
    await target.route("**/api/v1/questions**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [summary], failed: [] }),
      });
    });
    await target.route("**/api/v1/sessions/*/question", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: prompt }),
      });
    });
    let sentText = "";
    await target.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sentText = route.request().postDataJSON()?.text ?? "";
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await doubleTap();
    await previewMatches(/RECENT/);
    await doubleTap();
    await previewMatches(/Recent sessions/);

    const card = target.locator("#phone-question-panel");
    await expect.poll(() => card.isVisible()).toBe(true);
    await target
      .locator("#phone-question-choices")
      .getByRole("button", { name: "Yes", exact: true })
      .click();
    await expect.poll(() => sentText).toBe("Yes");
    // The answer came from the phone; the glasses are still on Home.
    const glass = await preview();
    expect(glass).toContain("OKTOSO");
    expect(glass).toContain("Recent sessions");
  });

  it("lets the phone reply to a session without the glasses", async () => {
    const select = requirePage().locator("#phone-session-select");
    await expect
      .poll(() =>
        select
          .locator("option")
          .evaluateAll((options) => options.map((option) => option.textContent ?? "")),
      )
      .toContain("Fix auth race in gateway");

    const text = requirePage().locator("#phone-text");
    await expect.poll(() => text.isDisabled()).toBe(true);
    await select.selectOption({ label: "Fix auth race in gateway" });
    await expect.poll(() => text.isDisabled()).toBe(false);

    await text.fill("Hello from the phone.");
    let posted = "";
    await requirePage().route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      posted = route.request().url();
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await requirePage().locator("#phone-send").click();
    await expect.poll(() => posted).toContain("/messages");
    expect(posted).toContain("desktop-opencode");
    // The reply came from the phone; the glasses are still on Home.
    const glass = await preview();
    expect(glass).toContain("OKTOSO");
    expect(glass).toContain("Inbox");
    expect(glass).toContain("Recent sessions");
  });

  it("reads a long reply suggestion before sending it", async () => {
    const longText =
      "Roll the migration out to the cookie path in staging, confirm the pairing redirect still works, then promote it to production after the checks pass and the digest is verified.";
    let sentText = "";
    await requirePage().route("**/reply-options**", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("mode") === "answer") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "reply-0",
              label: "Full rollout plan",
              text: longText,
              source: "model",
              action: "send",
            },
            {
              id: "reply-1",
              label: "Wait one more day.",
              text: "Wait one more day.",
              source: "model",
              action: "send",
            },
          ],
          generatedAt: 1,
          mode: "reply",
        }),
      });
    });
    await requirePage().route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sentText = route.request().postDataJSON()?.text ?? "";
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/Tap reply/);
    await textTap();
    await previewMatches(/REPLY/);
    expect(await listLabels()).toContain("Full rollout plan");

    // A short suggestion still sends in one tap; the long one opens REVIEW.
    await tapRowMatching(/^Full rollout plan$/);
    const review = await previewMatches(/REVIEW · Full rollout plan/);
    expect(review).toContain("Tap send");
    expect(await listLabels()).toContain("› Read full text…");
    expect(sentText).toBe("");

    await tapRowMatching(/^› Read full text…$/);
    const reader = await previewMatches(/READ · Full rollout plan/);
    expect(reader).toContain("Swipe read");
    await textTap();
    expect(sentText).toBe("");

    // One back returns to REVIEW; the reader never sends.
    await doubleTap();
    await previewMatches(/REVIEW · Full rollout plan/);
    await tapRowMatching(/^› Send$/);
    await previewMatches(/Refactor session index/);
    expect(sentText).toBe(longText);
  });

  it("opens the answer screen before a stale turn failure", async () => {
    // The Rust session has a provider-native question and an error. The
    // question wins the tap; the failure stays reachable from the answer
    // screen.
    await mockPendingQuestion(
      requirePage(),
      "desktop-opencode:ses_rust",
      "What should I name the replacement branch?",
    );
    await openAncientSession(/Port hub to Rust/);
    await previewMatches(/\? Answer/);
    await textTap();
    const answer = await previewMatches(/ANSWER/);
    expect(answer).not.toContain("TURN FAILED");
    expect(await listLabels()).toContain("› Failure");

    await tapRowMatching(/Failure/);
    await previewMatches(/TURN FAILED/);
    expect(await listLabels()).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Retry…"),
        expect.stringContaining("Back"),
      ]),
    );

    // Retry opens a confirmation with the model and effect before running.
    await tapRowMatching(/^Retry…$/);
    const confirm = await previewMatches(/RETRY TURN/);
    expect(confirm).toContain("On commandcode/claude-sonnet");
    expect(confirm).toContain("Removes failed turn");
    expect(await listLabels()).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Cancel"),
        expect.stringContaining("Retry"),
      ]),
    );
    await tapRowMatching(/^Cancel$/);
    await previewMatches(/TURN FAILED/);

    await doubleTap();
    await previewMatches(/ANSWER/);
    // Back acknowledges the turn failure, so the Failure row is gone.
    expect(await listLabels()).toContain("› Speak answer");
  });

  it("retries a failed turn only after confirming on the glass", async () => {
    let retryCalls = 0;
    await requirePage().route("**/api/v1/sessions/*/retry", async (route) => {
      retryCalls += 1;
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });
    await mockPendingQuestion(
      requirePage(),
      "desktop-opencode:ses_rust",
      "What should I name the replacement branch?",
    );
    await openAncientSession(/Port hub to Rust/);
    await previewMatches(/\? Answer/);
    await textTap();
    await previewMatches(/ANSWER/);
    await tapRowMatching(/Failure/);
    await previewMatches(/TURN FAILED/);
    await tapRowMatching(/^Retry…$/);
    await previewMatches(/RETRY TURN/);
    expect(retryCalls).toBe(0);
    await tapRowMatching(/^Retry$/);
    await expect.poll(() => retryCalls).toBe(1);
    await previewMatches(/\? Answer/);
  });

  it("keeps action rows stripped after the cursor moves", async () => {
    // A cursor move only rewrites the body; it must mirror the host rows, not
    // the preview labels, or the action chevron comes back as `› ›`.
    await mockPendingQuestion(
      requirePage(),
      "desktop-opencode:ses_rust",
      "What should I name the replacement branch?",
    );
    await openAncientSession(/Port hub to Rust/);
    await previewMatches(/\? Answer/);
    await textTap();
    await previewMatches(/ANSWER/);
    const bodyLines = async (): Promise<string[]> => {
      const page = await lastPage();
      const body = (page.textObject ?? []).find(
        (text: { containerName?: string }) => text.containerName === "body",
      );
      return String(body?.content ?? "").split("\n");
    };
    expect(await bodyLines()).toContain("› Speak answer");

    const current = requirePage();
    const rowCount = (await listLabels()).length;
    for (let step = 0; step < rowCount; step += 1) {
      await current.locator("#sim-down").click();
      await current.waitForTimeout(250);
      const moved = await bodyLines();
      expect(moved.filter((line) => /^› ›/.test(line))).toEqual([]);
    }
    expect((await bodyLines()).some((line) => /^› [^›]/.test(line))).toBe(true);
  });

  it("sends a suggested answer as free text", async () => {
    const target = requirePage();
    await target.route("**/api/v1/sessions/*/question", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            sessionRef: "desktop-opencode:ses_index",
            messageId: "msg_free",
            revision: "msg_free:1",
            askedAt: 1,
            generatedAt: 1,
            questions: [
              {
                id: "msg_free:q0",
                text: "Which branch should I target?",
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
          },
        }),
      });
    });
    let answerRequests = 0;
    await target.route("**/reply-options**", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("mode") !== "answer") {
        await route.continue();
        return;
      }
      answerRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "answer-0",
              label: "Ship it.",
              text: "Ship it.",
              source: "model",
              action: "send",
            },
            {
              id: "answer-1",
              label: "Not yet.",
              text: "Not yet.",
              source: "model",
              action: "send",
            },
          ],
          generatedAt: 1,
          mode: "answer",
        }),
      });
    });
    let sentText = "";
    await target.route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sentText = route.request().postDataJSON()?.text ?? "";
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await textTap();
    await previewMatches(/ANSWER/);

    const suggested = (await listLabels()).findIndex((label) =>
      /Suggested answers/.test(label),
    );
    expect(suggested).toBeGreaterThanOrEqual(0);
    // Moving the marker onto the door starts the fetch before the click.
    await listScroll(suggested);
    await expect.poll(() => answerRequests).toBe(1);
    // Moving away and back reuses the cache; no second request.
    await listScroll(0);
    await listScroll(suggested);
    expect(answerRequests).toBe(1);
    await send({ textEvent: { eventType: 0, eventSource: 0 } });

    await previewMatches(/SUGGESTED/);
    expect(answerRequests).toBe(1);
    expect(await listLabels()).toEqual(["Ship it.", "Not yet."]);

    await listTap(0);
    await previewMatches(/Refactor session index/);
    expect(sentText).toBe("Ship it.");
  });

  it("drops an Other sentinel and types on the phone instead", async () => {
    await requirePage().route(
      "**/api/v1/sessions/*/question",
      async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              sessionRef: "desktop-opencode:ses_index",
              messageId: "msg_sentinel",
              revision: "msg_sentinel:1",
              askedAt: 1,
              generatedAt: 1,
              questions: [
                {
                  id: "msg_sentinel:q0",
                  text: "Which branch should I target?",
                  kind: "choice",
                  choices: [
                    {
                      id: "c0",
                      label: "main",
                      text: "main",
                      kind: "choice",
                      source: "explicit",
                    },
                    {
                      id: "c1",
                      label: "Other",
                      text: "Other",
                      kind: "choice",
                      source: "explicit",
                    },
                  ],
                  allowsFreeText: true,
                  allowsVoice: false,
                  multiSelect: false,
                  risk: "normal",
                  confidence: "high",
                  source: "explicit",
                },
              ],
            },
          }),
        });
      },
    );

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await textTap();
    await previewMatches(/ANSWER/);

    const labels = await listLabels();
    expect(labels).toContain("1 main");
    expect(labels.some((label) => /Type/.test(label))).toBe(false);
    expect(labels).not.toContain("Other");

    // Typing is a phone surface: the glass has no Type row and no TYPE screen.
    const glass = await preview();
    expect(glass).not.toContain("TYPE");
    await requirePage().locator("#phone-question-type").click();
    await expect
      .poll(() =>
        requirePage().evaluate(() => document.activeElement?.id ?? ""),
      )
      .toBe("phone-text");
    expect(await preview()).not.toContain("TYPE");
  });

  it("fills a batch question from its own suggested answers", async () => {
    await requirePage().route(
      "**/api/v1/sessions/*/question",
      async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              sessionRef: "desktop-opencode:ses_index",
              messageId: "msg_batch",
              revision: "msg_batch:1",
              askedAt: 1,
              generatedAt: 1,
              questions: [
                {
                  id: "msg_batch:q0",
                  text: "Which branch should I target?",
                  kind: "choice",
                  choices: [
                    {
                      id: "b0",
                      label: "main",
                      text: "main",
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
                  id: "msg_batch:q1",
                  text: "How should I land the history?",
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
            },
          }),
        });
      },
    );
    const suggestionRequests: Array<string | null> = [];
    await requirePage().route("**/reply-options**", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("mode") !== "answer") {
        await route.continue();
        return;
      }
      suggestionRequests.push(url.searchParams.get("questionId"));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "answer-0",
              label: "Rebase onto main.",
              text: "Rebase onto main.",
              source: "model",
              action: "send",
            },
            {
              id: "answer-1",
              label: "Keep the merge commit.",
              text: "Keep the merge commit.",
              source: "model",
              action: "send",
            },
          ],
          generatedAt: 1,
          mode: "answer",
        }),
      });
    });
    let sent: { text?: string; answers?: unknown[] } | undefined;
    await requirePage().route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sent = route.request().postDataJSON() ?? {};
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await textTap();
    await previewMatches(/ANSWER · 2 questions/);
    await tapRowMatching(/^› Answer 2 questions$/);

    // Answer Q1 with a choice, then open Q2's own suggestions.
    await previewMatches(/ANSWER · Q1\/2/);
    await tapRowMatching(/^1 main$/);
    await previewMatches(/ANSWER · Q2\/2/);
    expect(await listLabels()).toContain("› Suggested answers");

    await tapRowMatching(/^› Suggested answers$/);
    const suggestion = await previewMatches(/SUGGESTED · Q2\/2/);
    expect(suggestion).toContain("How should I land the history?");
    expect(await listLabels()).toEqual([
      "Rebase onto main.",
      "Keep the merge commit.",
    ]);
    expect(suggestionRequests).toEqual(["msg_batch:q1"]);
    expect(sent).toBeUndefined();

    await tapRowMatching(/^Rebase onto main\.$/);
    const review = await previewMatches(/REVIEW · 2 answers/);
    expect(review).toContain("2 Rebase onto main.");
    expect(sent).toBeUndefined();
  });

  it("answers a two-question batch on the glass and sends from review", async () => {
    await requirePage().route(
      "**/api/v1/sessions/*/question",
      async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              sessionRef: "desktop-opencode:ses_index",
              messageId: "msg_batch",
              revision: "msg_batch:1",
              askedAt: 1,
              generatedAt: 1,
              questions: [
                {
                  id: "msg_batch:q0",
                  text: "Which branch should I target?",
                  kind: "choice",
                  choices: [
                    {
                      id: "b0",
                      label: "release/2.4",
                      text: "release/2.4",
                      kind: "choice",
                      source: "explicit",
                    },
                    {
                      id: "b1",
                      label: "main",
                      text: "main",
                      kind: "choice",
                      source: "explicit",
                    },
                  ],
                  allowsFreeText: true,
                  allowsVoice: false,
                  multiSelect: false,
                  risk: "normal",
                  confidence: "high",
                  source: "explicit",
                },
                {
                  id: "msg_batch:q1",
                  text: "Should I force push?",
                  kind: "boolean",
                  choices: [
                    {
                      id: "b2",
                      label: "No",
                      text: "No",
                      kind: "boolean",
                      source: "explicit",
                    },
                    {
                      id: "b3",
                      label: "Yes",
                      text: "Yes",
                      kind: "boolean",
                      source: "explicit",
                    },
                  ],
                  allowsFreeText: false,
                  allowsVoice: false,
                  multiSelect: false,
                  risk: "destructive",
                  confidence: "high",
                  source: "explicit",
                },
              ],
            },
          }),
        });
      },
    );
    let sent: { text?: string; answers?: unknown[] } = {};
    await requirePage().route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sent = route.request().postDataJSON() ?? {};
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await textTap();
    const entry = await previewMatches(/ANSWER/);
    expect(entry).toContain("ANSWER · 2 questions");
    expect(await listLabels()).toEqual(["› Answer 2 questions"]);

    await tapRowMatching(/^› Answer 2 questions$/);
    await previewMatches(/ANSWER · Q1\/2/);
    expect(await listLabels()).toContain("1 release/2.4");
    await tapRowMatching(/^1 release\/2\.4$/);

    await previewMatches(/ANSWER · Q2\/2/);
    expect(await listLabels()).toContain("2 Yes");
    await tapRowMatching(/^2 Yes$/);

    const review = await previewMatches(/REVIEW · 2 answers/);
    expect(review).toContain("1 release/2.4");
    await tapRowMatching(/^› Send all$/);
    await previewMatches(/SENT/);

    expect(sent.text).toBe("1. release/2.4\n2. Yes");
    expect(sent.answers).toHaveLength(2);
    expect(sent.answers?.[0]).toMatchObject({
      questionId: "msg_batch:q0",
      choiceId: "b0",
      source: "choice",
    });
    expect(sent.answers?.[1]).toMatchObject({
      questionId: "msg_batch:q1",
      choiceId: "b3",
      source: "boolean",
    });
  });

  it("reads an overflowing question and sends a choice in one tap", async () => {
    const longQuestion =
      "Which migration strategy should we use for the session index, given that the table is large and the deploy cannot take a write lock for more than a few seconds? The previous attempt stalled because the backfill held a lock for eleven minutes, and the rollback path was never tested.";
    const longDescription = [
      "Yes, take the MetaHuman spike. Best visual quality, but three days of setup,",
      "a heavier build, and a dependency on the Epic toolchain the team has not used before.",
      "It also needs a Windows machine for the first bake, a separate CI runner with a GPU,",
      "and a licensing review that has to happen before any code lands.",
      "The team has no prior experience with it, so the first week is realistically a training week.",
      "The renderer also changes how we author materials, which ripples into the art pipeline and the review process.",
    ].join(" ");

    await requirePage().route(
      "**/api/v1/sessions/*/question",
      async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              sessionRef: "desktop-opencode:ses_index",
              messageId: "msg_long",
              revision: "msg_long:1",
              askedAt: 1,
              generatedAt: 1,
              questions: [
                {
                  id: "msg_long:q0",
                  text: longQuestion,
                  kind: "choice",
                  choices: [
                    {
                      id: "c0",
                      label: "MetaHuman spike",
                      text: "MetaHuman spike",
                      description: longDescription,
                      kind: "choice",
                      source: "explicit",
                    },
                    {
                      id: "c1",
                      label: "In-house pass",
                      text: "In-house pass",
                      kind: "choice",
                      source: "explicit",
                    },
                  ],
                  allowsFreeText: true,
                  allowsVoice: false,
                  multiSelect: false,
                  risk: "normal",
                  confidence: "high",
                  source: "explicit",
                },
              ],
            },
          }),
        });
      },
    );
    let sentText = "";
    await requirePage().route("**/api/v1/sessions/*/messages", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      sentText = route.request().postDataJSON()?.text ?? "";
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await openSession(/Refactor session index/);
    await previewMatches(/\? Answer/);
    await textTap();
    await previewMatches(/ANSWER/);
    expect((await listLabels()).slice(0, 3)).toEqual([
      "› Read question…",
      "1 MetaHuman spike",
      "2 In-house pass",
    ]);
    const answerPage = await lastPage();
    const answerBody =
      (answerPage.textObject ?? []).find(
        (text: { containerName?: string }) => text.containerName === "body",
      )?.content ?? "";
    expect(answerBody).toContain("› Read question…");
    expect(answerBody).not.toContain("› ›");

    await tapRowMatching(/^› Read question…$/);
    const questionReader = await previewMatches(/QUESTION/);
    expect(questionReader).toContain("Swipe read · Back ×2 · 1-");
    await textTap();
    expect(await preview()).toContain("QUESTION");
    expect(sentText).toBe("");

    await doubleTap();
    await previewMatches(/ANSWER/);
    await tapRowMatching(/^1 MetaHuman spike$/);
    await previewMatches(/SENT/);
    expect(sentText).toBe("MetaHuman spike");
  });

  it("reviews and sends a pending relay from the Inbox", async () => {
    const longMessage = [
      "Check the lease and reply with the release line.",
      "Context: the orchestrator rotated the grant after the last restart.",
      `${"detail ".repeat(80)}END-OF-RELAY`,
    ].join("\n");
    const created = await fetch(`${BASE_URL}/api/v1/handoffs`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: longMessage,
        reason: "The source agent needs the lease line.",
        evidence: "lease ae0e52fd",
      }),
    });
    expect(created.status).toBe(201);
    const handoff = (await created.json()) as {
      data: { id: string };
    };
    const cleanupIDs = [handoff.data.id];
    try {
      await listTap(0);
      await previewMatches(/ATTENTION/);
      await tapRowMatching(/Relay to Refactor session index/);
      await previewMatches(/Relay to Refactor session index/);
      expect(await listLabels()).toEqual([
        "Send relay",
        "Read relay…",
        "Cancel",
        "Open chat",
      ]);

      await tapRowMatching(/^Read relay…$/);
      const reader = await previewMatches(/RELAY · Refactor session index/);
      expect(reader).toContain("Swipe read · Back ×2 · 1-");
      for (let step = 0; step < 16; step += 1) {
        await send({ textEvent: { eventType: 2, eventSource: 0 } });
      }
      const readerEnd = await preview();
      expect(readerEnd).toContain("END-OF-RELAY");
      expect(readerEnd).toContain("Evidence: lease ae0e52fd");
      await doubleTap();
      await previewMatches(/Send relay/);

      const approved = requirePage().waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/api/v1/handoffs/${handoff.data.id}/approve`) &&
          response.request().method() === "POST",
      );
      await tapRowMatching(/^Send relay$/);
      const approvedResponse = await approved;
      expect(approvedResponse.ok()).toBe(true);
      const approvedBody = (await approvedResponse.json()) as {
        data: { status: string };
      };
      expect(approvedBody.data.status).toBe("sent");
      await expect
        .poll(() => preview())
        .not.toContain("Relay to Refactor session index");

      // A second pending relay is declined from the same flow.
      const second = await fetch(`${BASE_URL}/api/v1/handoffs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sourceRef: "desktop-opencode:ses_auth",
          targetRef: "desktop-opencode:ses_index",
          message: "Cancel this relay.",
        }),
      });
      expect(second.status).toBe(201);
      const secondHandoff = (await second.json()) as {
        data: { id: string };
      };
      cleanupIDs.push(secondHandoff.data.id);
      await previewMatches(/Relay to Refactor session index/);
      await tapRowMatching(/Relay to Refactor session index/);
      await previewMatches(/Cancel this relay/);
      expect(await listLabels()).toEqual(["Send relay", "Cancel", "Open chat"]);
      const cancelled = requirePage().waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/api/v1/handoffs/${secondHandoff.data.id}/cancel`) &&
          response.request().method() === "POST",
      );
      await tapRowMatching(/^Cancel$/);
      expect((await cancelled).ok()).toBe(true);
      await expect
        .poll(() => preview())
        .not.toContain("Relay to Refactor session index");
    } finally {
      for (const id of cleanupIDs) {
        await fetch(
          `${BASE_URL}/api/v1/handoffs/${encodeURIComponent(id)}/cancel`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${TOKEN}` },
          },
        ).catch(() => undefined);
      }
    }
  });

  it("lists and acts on pending relays from the phone needs panel", async () => {
    const page = requirePage();
    await page.setViewportSize({ width: 320, height: 844 });
    const created = await fetch(`${BASE_URL}/api/v1/handoffs`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "Cancel this relay from the phone.",
        reason: "The phone should own the same pending list.",
      }),
    });
    expect(created.status).toBe(201);
    const first = (await created.json()) as { data: { id: string } };
    const cleanupIDs = [first.data.id];
    let second: { data: { id: string } } | undefined;

    try {
      const needs = page.locator("#phone-needs-panel");
      await expect.poll(() => needs.isVisible()).toBe(true);
      const firstRow = page
        .locator("#phone-needs-list button")
        .filter({ hasText: "Relay to Refactor session index" })
        .first();
      await expect.poll(() => firstRow.isVisible()).toBe(true);
      expect(
        await page.locator("#phone-needs-count").innerText(),
      ).toMatch(/^\d+ open$/);
      await firstRow.click();

      const relay = page.locator("#phone-relay-panel");
      await expect.poll(() => relay.isVisible()).toBe(true);
      await expect
        .poll(() => page.locator("#phone-relay-title").innerText())
        .toBe("Relay to Refactor session index");
      await expect
        .poll(() => page.locator("#phone-relay-route").innerText())
        .toBe("From Fix auth race in gateway to Refactor session index");
      await expect
        .poll(() => page.locator("#phone-relay-reason").innerText())
        .toContain("The phone should own the same pending list.");
      await expect
        .poll(() => page.locator("#phone-relay-message").innerText())
        .toContain("Cancel this relay from the phone.");
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);

      await page.locator("#phone-relay-close").click();
      await expect.poll(() => relay.isVisible()).toBe(false);
      await expect.poll(() => needs.isVisible()).toBe(true);

      await firstRow.click();
      const cancelled = page.waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/api/v1/handoffs/${first.data.id}/cancel`) &&
          response.request().method() === "POST",
      );
      await page.locator("#phone-relay-cancel").click();
      expect((await cancelled).ok()).toBe(true);
      await expect.poll(() => relay.isVisible()).toBe(false);
      await expect
        .poll(() => page.locator("#phone-needs-list button").filter({
          hasText: "Relay to Refactor session index",
        }).count())
        .toBe(0);

      const createdSecond = await fetch(`${BASE_URL}/api/v1/handoffs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sourceRef: "desktop-opencode:ses_auth",
          targetRef: "desktop-opencode:ses_index",
          message: "Send this relay from the phone.",
          evidence: "phone relay evidence",
        }),
      });
      expect(createdSecond.status).toBe(201);
      second = (await createdSecond.json()) as { data: { id: string } };
      cleanupIDs.push(second.data.id);

      const secondRow = page
        .locator("#phone-needs-list button")
        .filter({ hasText: "Relay to Refactor session index" })
        .first();
      await expect.poll(() => secondRow.isVisible()).toBe(true);
      await secondRow.click();
      await expect
        .poll(() => page.locator("#phone-relay-message").innerText())
        .toContain("Send this relay from the phone.");
      await expect
        .poll(() => page.locator("#phone-relay-evidence").innerText())
        .toContain("Evidence: phone relay evidence");
      const approved = page.waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/api/v1/handoffs/${second!.data.id}/approve`) &&
          response.request().method() === "POST",
      );
      await page.locator("#phone-relay-send").click();
      const approvedResponse = await approved;
      expect(approvedResponse.ok()).toBe(true);
      const approvedBody = (await approvedResponse.json()) as {
        data: { status: string };
      };
      expect(approvedBody.data.status).toBe("sent");
      await expect.poll(() => relay.isVisible()).toBe(false);
      await expect
        .poll(() => page.locator("#phone-needs-list button").filter({
          hasText: "Relay to Refactor session index",
        }).count())
        .toBe(0);
    } finally {
      for (const id of cleanupIDs) {
        await fetch(
          `${BASE_URL}/api/v1/handoffs/${encodeURIComponent(id)}/cancel`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${TOKEN}` },
          },
        ).catch(() => undefined);
      }
    }
  });

  it("configures Even G2 reply suggestions in the phone panel", async () => {
    const current = requirePage();
    await current.locator("#reply-assistant summary").click();
    await current.locator("#reply-separate").check();
    await current.locator("#reply-enabled").uncheck();
    await expect
      .poll(() => current.locator("#reply-fields").isVisible())
      .toBe(false);
    await current.locator("#reply-enabled").check();
    await expect
      .poll(() => current.locator("#reply-fields").isVisible())
      .toBe(true);
    await current.locator("#reply-base-url").fill("https://g2.example/v1");
    await current.route(
      "**/api/v1/settings/assistant/reply-g2/models",
      (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              data: ["glass-model", "other-model"],
              baseUrl: "https://g2.example/v1",
            },
          }),
        }),
    );
    try {
      expect(
        await current
          .locator("#reply-model")
          .evaluate((element) => element.tagName),
      ).toBe("SELECT");
      await current.locator("#reply-models").click();
      await current
        .getByText("Loaded 2 models.")
        .waitFor({ state: "visible" });
      await current.locator("#reply-model").selectOption("glass-model");
      await current.locator("#reply-save").click();
      await current.getByText("Reply suggestions saved.").waitFor();
      const response = await current.request.get(
        `${BASE_URL}/api/v1/settings/assistant`,
        { headers: { Authorization: `Bearer ${TOKEN}` } },
      );
      const body = (await response.json()) as {
        data: { g2Reply?: { enabled: boolean; model: string; baseUrl: string } };
      };
      expect(body.data.g2Reply).toMatchObject({
        enabled: true,
        baseUrl: "https://g2.example/v1",
        model: "glass-model",
      });
    } finally {
      await current.unroute("**/api/v1/settings/assistant/reply-g2/models");
      await current.request.put(
        `${BASE_URL}/api/v1/settings/assistant/reply-g2`,
        {
          headers: { Authorization: `Bearer ${TOKEN}` },
          data: { g2Reply: null },
        },
      );
    }
  });
});
