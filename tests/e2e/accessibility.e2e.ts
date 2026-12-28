import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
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

const TOKEN = "e2e-a11y-token-long-enough";
/** Picked at startup so a dev hub on a fixed port cannot shadow the suite. */
let HUB_PORT = 0;
let BASE_URL = "";

let providers: FakeProviderServer[] = [];
let root: string | undefined;
let hub: ChildProcess | undefined;
let browser: Browser | undefined;
let context: BrowserContext | undefined;
let page: Page | undefined;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not reserve a hub port")));
        return;
      }
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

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
  throw new Error("The accessibility E2E hub did not become healthy");
}

function requirePage(): Page {
  if (!page) throw new Error("The accessibility E2E page is not ready");
  return page;
}

async function openSession(title: string): Promise<void> {
  const current = requirePage();
  await current.getByRole("button", { name: "Sessions" }).click();
  await current
    .getByRole("button", { name: new RegExp(title) })
    .first()
    .click({ timeout: 15_000 });
  await current.locator(".chat-composer textarea").waitFor({ timeout: 15_000 });
}

/** Visible buttons and links that carry no text need an explicit name. */
async function unnamedControls(): Promise<string[]> {
  const current = requirePage();
  return current.evaluate(() => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    };
    return Array.from(document.querySelectorAll("button, a[href]"))
      .filter(visible)
      .filter((element) => (element.textContent ?? "").trim() === "")
      .filter(
        (element) =>
          !element.getAttribute("aria-label") &&
          !element.getAttribute("aria-labelledby") &&
          !element.getAttribute("title"),
      )
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`);
  });
}

beforeAll(async () => {
  HUB_PORT = await freePort();
  BASE_URL = `http://127.0.0.1:${HUB_PORT}`;
  providers = await Promise.all([
    createFakeProviderServer({ kind: "opencode", port: 0 }),
    createFakeProviderServer({ kind: "openwebui", port: 0 }),
  ]);
  root = await mkdtemp(join(tmpdir(), "oktoso-a11y-e2e-"));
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
  browser = await chromium.launch({ headless: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  hub?.kill("SIGTERM");
  await Promise.all(providers.map((provider) => provider.close()));
  if (root) await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  if (!browser) throw new Error("The accessibility E2E browser is not ready");
  context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
  });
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
});

describe("access credential", () => {
  async function accessPanel() {
    const current = requirePage();
    await current.goto(`${BASE_URL}/settings`);
    const panel = current.locator(".panel").filter({
      has: current.getByRole("heading", { name: "Access" }),
    });
    await panel.waitFor({ timeout: 15_000 });
    return panel;
  }

  it("shows the owner credential and its permanence", async () => {
    const panel = await accessPanel();
    await panel.getByText("Owner", { exact: true }).waitFor();
    await panel.getByText("Never", { exact: true }).waitFor();
    await panel
      .getByText(/Pairing links, metrics, and MCP tokens require it/)
      .waitFor();
  });

  it("shows a paired session and its expiry", async () => {
    const current = requirePage();
    const pair = await current.request.post(`${BASE_URL}/api/v1/auth/pair`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(pair.ok()).toBe(true);
    const { code } = (await pair.json()) as { code: string };
    const connect = await current.request.post(
      `${BASE_URL}/api/v1/auth/connect`,
      { data: { code } },
    );
    expect(connect.ok()).toBe(true);
    const { token } = (await connect.json()) as { token: string };

    if (!browser) throw new Error("The accessibility E2E browser is not ready");
    const pairedContext = await browser.newContext({
      serviceWorkers: "block",
    });
    const paired = await pairedContext.newPage();
    try {
      await paired.addInitScript((next) => {
        sessionStorage.setItem("oktoso-token", next);
      }, token);
      await paired.goto(`${BASE_URL}/settings`);
      const panel = paired.locator(".panel").filter({
        has: paired.getByRole("heading", { name: "Access" }),
      });
      await panel.getByText("Phone", { exact: true }).waitFor({ timeout: 15_000 });
      await panel
        .getByText(/No pairing, metrics, or MCP-token administration/)
        .waitFor({ timeout: 15_000 });
      await expect(panel.innerText()).resolves.not.toContain("Never");
    } finally {
      await pairedContext.close();
    }
  });

  it("keeps the Access panel inside narrow widths", async () => {
    const current = requirePage();
    for (const width of [390, 320]) {
      await current.setViewportSize({ width, height: 844 });
      await current.goto(`${BASE_URL}/settings`);
      const panel = current.locator(".panel").filter({
        has: current.getByRole("heading", { name: "Access" }),
      });
      await panel.waitFor({ timeout: 15_000 });
      const overflow = await current.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      const box = await panel.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  });
});

describe("design themes", () => {
  it("switches, persists, and keeps the mode toggle on the chosen design", async () => {
    const current = requirePage();
    await current.goto(`${BASE_URL}/settings`);
    const group = current.getByRole("group", { name: "Design theme" });
    await group.waitFor({ timeout: 15_000 });

    const oktoso = group.getByRole("button", { name: /^Oktoso/ });
    const broadside = group.getByRole("button", { name: /^Broadside/ });
    await expect(group.getByRole("button").count()).resolves.toBe(4);
    await expect(oktoso.getAttribute("aria-pressed")).resolves.toBe("true");

    await broadside.click();
    await expect(current.evaluate(() => document.documentElement.dataset.design)).resolves.toBe(
      "broadside",
    );
    await expect(current.evaluate(() => localStorage.getItem("oktoso-design"))).resolves.toBe(
      "broadside",
    );
    await expect(broadside.getAttribute("aria-pressed")).resolves.toBe("true");

    await current.reload();
    await group.waitFor({ timeout: 15_000 });
    await expect(broadside.getAttribute("aria-pressed")).resolves.toBe("true");
    await expect(
      current.evaluate(() => getComputedStyle(document.querySelector(".topbar-title")!).fontFamily),
    ).resolves.toContain("Instrument Serif");

    const themeBefore = await current.evaluate(() => document.documentElement.dataset.theme);
    await current.getByRole("button", { name: /Use (light|dark) theme/ }).click();
    await expect(current.evaluate(() => document.documentElement.dataset.theme)).resolves.not.toBe(
      themeBefore,
    );
    await expect(current.evaluate(() => document.documentElement.dataset.design)).resolves.toBe(
      "broadside",
    );

    await current.evaluate(() => localStorage.removeItem("oktoso-design"));
  });

  it("keeps every design inside a phone viewport across the main views", async () => {
    const current = requirePage();
    await current.setViewportSize({ width: 390, height: 844 });
    const overflow = () =>
      current.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    for (const [id, label] of [
      ["flight", "Flight Deck"],
      ["broadside", "Broadside"],
      ["prism", "Prism"],
    ] as const) {
      await current.goto(`${BASE_URL}/settings`);
      await current.evaluate((value) => localStorage.setItem("oktoso-design", value), id);
      await current.reload();
      const option = current
        .getByRole("group", { name: "Design theme" })
        .getByRole("button", { name: new RegExp(`^${label}`) });
      await option.waitFor({ timeout: 15_000 });
      await expect(option.getAttribute("aria-pressed")).resolves.toBe("true");
      expect(await overflow(), `${id} /settings`).toBeLessThanOrEqual(0);

      for (const route of ["/inbox", "/sessions", "/providers"]) {
        await current.goto(`${BASE_URL}${route}`);
        await current.locator(".topbar-title").waitFor({ timeout: 15_000 });
        expect(await overflow(), `${id} ${route}`).toBeLessThanOrEqual(0);
      }

      await openSession("Fix auth race in gateway");
      expect(await overflow(), `${id} chat`).toBeLessThanOrEqual(0);
    }

    await current.evaluate(() => localStorage.removeItem("oktoso-design"));
  });
});

describe("handoff policy panel", () => {
  it("stays inside narrow widths and names its controls", async () => {
    const current = requirePage();
    const widths = [
      [1440, "dark"],
      [1024, "light"],
      [390, "dark"],
      [320, "light"],
    ] as const;
    for (const [width, theme] of widths) {
      await current.setViewportSize({ width, height: 900 });
      await current.addInitScript((next) => {
        localStorage.setItem("oktoso-theme", next);
      }, theme);
      await current.goto(`${BASE_URL}/settings?section=automation`);
      await expect(
        current.evaluate(() => document.documentElement.dataset.theme),
      ).resolves.toBe(theme);
      const panel = current.locator(".panel").filter({
        has: current.getByRole("heading", { name: "Handoffs" }),
      });
      await panel.waitFor({ timeout: 15_000 });
      const autoToggle = panel.getByRole("checkbox", {
        name: /Auto-approve replies/,
      });
      await autoToggle.waitFor({ timeout: 15_000 });
      await expect(autoToggle.count()).resolves.toBe(1);
      await expect(
        panel.getByRole("button", { name: "Pause automatic replies" }).count(),
      ).resolves.toBe(0);
      await autoToggle.check();
      const pause = panel.getByRole("button", {
        name: "Pause automatic replies",
      });
      await pause.waitFor({ timeout: 15_000 });
      await expect(pause.count()).resolves.toBe(1);
      const overflow = await current.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${width}px document overflow`).toBeLessThanOrEqual(0);
      const box = await panel.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await autoToggle.uncheck();
      await expect
        .poll(() => panel.locator(".handoff-policy-status").textContent())
        .toBe("Off");
    }
  });
});

describe("settings sections", () => {
  it("switches sections by keyboard and preserves an unsaved edit", async () => {
    const current = requirePage();
    await current.goto(`${BASE_URL}/settings?section=assistant`);
    const tabs = current.getByRole("tablist", { name: "Settings sections" });
    await tabs.waitFor({ timeout: 15_000 });
    const assistant = tabs.getByRole("tab", { name: "Assistant" });
    const notifications = tabs.getByRole("tab", { name: "Notifications" });
    await expect(assistant.getAttribute("aria-selected")).resolves.toBe("true");

    const replyPanel = current.locator("article.panel").filter({
      has: current.getByRole("heading", {
        name: "Reply assistance",
        exact: true,
      }),
    });
    const replyToggle = replyPanel.getByLabel(
      "Enable contextual reply suggestions",
    );
    const initiallyChecked = await replyToggle.isChecked();
    if (initiallyChecked) await replyToggle.uncheck();
    else await replyToggle.check();
    await expect(
      replyPanel.locator(".settings-save-status").textContent(),
    ).resolves.toContain("Unsaved changes");

    await assistant.focus();
    await current.keyboard.press("ArrowRight");
    await expect(notifications.getAttribute("aria-selected")).resolves.toBe(
      "true",
    );
    await expect.poll(() => current.url()).toContain("section=notifications");
    await expect
      .poll(() =>
        notifications.evaluate((element) => element === document.activeElement),
      )
      .toBe(true);

    await tabs.getByRole("tab", { name: "General" }).click();
    await expect
      .poll(() => current.url())
      .not.toContain("section=");
    await tabs.getByRole("tab", { name: "Assistant" }).click();
    await replyPanel.waitFor({ timeout: 15_000 });
    await expect
      .poll(() => replyToggle.isChecked())
      .toBe(!initiallyChecked);
    await expect(
      replyPanel.locator(".settings-save-status").textContent(),
    ).resolves.toContain("Unsaved changes");

    const search = current.getByRole("searchbox", { name: "Search settings" });
    await search.fill("local data");
    await current
      .getByRole("button", { name: /Local data/ })
      .first()
      .click();
    await expect.poll(() => current.url()).toContain("section=data");
    await current
      .getByRole("tab", { name: "Data" })
      .and(current.locator('[aria-selected="true"]'))
      .waitFor({ timeout: 15_000 });
    await current
      .getByRole("heading", { name: "Local data" })
      .waitFor({ state: "visible", timeout: 15_000 });
  });
});

describe("landmarks and headings", () => {
  it("renders exactly one h1 on every main view", async () => {
    const current = requirePage();
    const views = [
      ["/foundation", "Overview"],
      ["/inbox", "Inbox"],
      ["/sessions", "Sessions"],
      ["/search", "Search"],
      ["/providers", "Providers"],
      ["/settings", "Settings"],
    ] as const;

    for (const [path, title] of views) {
      await current.goto(`${BASE_URL}${path}`);
      await current.locator(".topbar-title").waitFor({ timeout: 15_000 });
      await expect(
        current.locator("h1").count(),
        `${path} has one h1`,
      ).resolves.toBe(1);
      await expect(current.locator(".topbar-title").textContent()).resolves.toBe(
        title,
      );
    }

    await current.route("**/api/v1/sessions/*/messages*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: Array<Record<string, unknown>>;
      };
      body.data.push({
        id: "msg_a11y_heading",
        sessionRef: "desktop-opencode:ses_auth",
        role: "assistant",
        parts: [{ type: "text", text: "# Transcript heading\n\nBody copy." }],
        createdAt: Date.now(),
      });
      await route.fulfill({
        status: response.status(),
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    });

    await openSession("Fix auth race in gateway");
    await expect(current.locator("h1").count()).resolves.toBe(1);
    // Markdown headings in the transcript shift below the page title.
    await expect(
      current.locator(".chat-message-parts h1").count(),
    ).resolves.toBe(0);
    await expect(
      current.locator(".chat-message-parts h2").last().textContent(),
    ).resolves.toContain("Transcript heading");
  });

  it("marks the current destination and the active session row", async () => {
    const current = requirePage();
    await openSession("Fix auth race in gateway");

    await expect(
      current.locator('.rail-item[aria-current="page"]').count(),
    ).resolves.toBe(1);
    await expect(
      current.locator('.rail-item[aria-current="page"]').textContent(),
    ).resolves.toContain("Sessions");

    await current.locator('.chat-sidebar .session-list-item').first().waitFor();
    await expect(
      current.locator('.chat-sidebar .session-list-item[aria-current="page"]').count(),
    ).resolves.toBe(1);
  });
});

describe("inbox filters", () => {
  it("exposes one pressed filter and keeps the count in the name", async () => {
    const current = requirePage();
    await current.goto(`${BASE_URL}/inbox`);
    await current.locator(".inbox-tabs .chip").first().waitFor();

    await expect(
      current.locator('.inbox-tabs .chip[aria-pressed="true"]').count(),
    ).resolves.toBe(1);
    await expect(
      current.locator(".inbox-tabs .chip").first().getAttribute("aria-label"),
    ).resolves.toMatch(/^All, \d+ items?$/);

    await current
      .getByRole("button", { name: /^Questions, \d+ items?$/ })
      .click();
    await current.waitForFunction(() => window.location.search.includes("filter=question"));

    await expect(
      current.locator('.inbox-tabs .chip[aria-pressed="true"]').count(),
    ).resolves.toBe(1);
    await expect(
      current
        .getByRole("button", { name: /^Questions, \d+ items?$/ })
        .getAttribute("aria-pressed"),
    ).resolves.toBe("true");
    await expect(
      current
        .getByRole("button", { name: /^All, \d+ items?$/ })
        .getAttribute("aria-pressed"),
    ).resolves.toBe("false");
  });
});

describe("modal focus handling", () => {
  it("traps Tab in the Inspector sheet and restores focus to its opener", async () => {
    const current = requirePage();
    await current.setViewportSize({ width: 390, height: 844 });
    await openSession("Fix auth race in gateway");

    const toggle = current.getByRole("button", { name: /^Inspector/ });
    await toggle.focus();
    await toggle.click();

    const sheet = current.getByRole("dialog", { name: "Inspector" });
    await sheet.waitFor({ timeout: 3_000 });
    await expect(sheet.getAttribute("aria-modal")).resolves.toBe("true");
    await expect(
      current.evaluate(() =>
        Boolean(
          document
            .querySelector("#session-inspector")
            ?.contains(document.activeElement),
        ),
      ),
    ).resolves.toBe(true);

    // Backwards from the first control stays inside the sheet.
    await current.keyboard.press("Shift+Tab");
    await expect(
      current.evaluate(() =>
        Boolean(
          document
            .querySelector("#session-inspector")
            ?.contains(document.activeElement),
        ),
      ),
    ).resolves.toBe(true);

    // Forward from the last visible Details control wraps to the close
    // control; controls in the hidden Artifacts tab are skipped.
    const detailsPanel = current.locator("#session-details");
    await detailsPanel.getByRole("button", { name: "Mark read" }).focus();
    await current.keyboard.press("Tab");
    await expect
      .poll(() =>
        current.evaluate(() => ({
          inside: Boolean(
            document
              .querySelector("#session-inspector")
              ?.contains(document.activeElement),
          ),
          hiddenArtifacts: Boolean(
            document.activeElement?.closest("#session-artifacts"),
          ),
          name: document.activeElement?.getAttribute("aria-label"),
        })),
      )
      .toEqual({ inside: true, hiddenArtifacts: false, name: "Close inspector" });

    await current.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden", timeout: 3_000 });
    await expect(
      current.evaluate(() =>
        Boolean(document.activeElement?.classList.contains("topbar-inspector")),
      ),
    ).resolves.toBe(true);
  });

  it("traps Tab in the model and agent sheet and restores focus to the chip", async () => {
    const current = requirePage();
    await current.setViewportSize({ width: 390, height: 844 });
    await openSession("Fix auth race in gateway");

    const chip = current.getByRole("button", { name: /Model and agent/ });
    await chip.waitFor({ timeout: 15_000 });
    await chip.focus();
    await chip.click();

    const sheet = current.getByRole("dialog", { name: "Model & agent" });
    await sheet.waitFor({ timeout: 3_000 });
    await current.keyboard.press("Shift+Tab");
    await expect(
      current.evaluate(() =>
        Boolean(
          document
            .querySelector("#composer-context-sheet")
            ?.contains(document.activeElement),
        ),
      ),
    ).resolves.toBe(true);

    await current.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden", timeout: 3_000 });
    await expect(
      current.evaluate(() =>
        Boolean(document.activeElement?.classList.contains("composer-context-chip")),
      ),
    ).resolves.toBe(true);
  });
});

describe("accessible names", () => {
  it("names every icon-only control on the list and chat surfaces", async () => {
    const current = requirePage();

    for (const path of ["/inbox", "/sessions", "/providers", "/settings"]) {
      await current.goto(`${BASE_URL}${path}`);
      await current.locator(".topbar-title").waitFor({ timeout: 15_000 });
      await expect(unnamedControls(), `${path} icon-only controls`).resolves.toEqual([]);
    }

    const theme = current.getByRole("button", {
      name: /Switch to (light|dark) theme/,
    });
    await expect(theme.count()).resolves.toBe(1);

    await openSession("Fix auth race in gateway");
    await expect(unnamedControls(), "chat icon-only controls").resolves.toEqual([]);
    await expect(
      current.getByRole("button", { name: "Back", exact: true }).count(),
    ).resolves.toBe(1);

    await current.setViewportSize({ width: 390, height: 844 });
    await current.getByRole("button", { name: /^Inspector/ }).click();
    await current.getByRole("dialog", { name: "Inspector" }).waitFor();
    await expect(unnamedControls(), "inspector icon-only controls").resolves.toEqual([]);
    await expect(
      current.getByRole("button", { name: "Close inspector" }).count(),
    ).resolves.toBe(1);
  });

  it("keeps the hidden jump pill out of the tab order", async () => {
    const current = requirePage();
    await openSession("Refactor session index");

    const panel = current.locator(".chat-panel");
    await current.locator(".chat-message").first().waitFor({ timeout: 15_000 });
    await current.waitForFunction(
      () => {
        const element = document.querySelector(".chat-panel");
        return Boolean(element && element.scrollHeight > element.clientHeight + 8);
      },
      undefined,
      { timeout: 15_000 },
    );
    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      element.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    await panel.evaluate((element) => {
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
      element.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    const jump = current.locator(".chat-jump-float");
    await expect
      .poll(() => jump.getAttribute("data-visible"), { timeout: 15_000 })
      .toBe("true");
    await expect(jump.getAttribute("aria-hidden")).resolves.toBeNull();
    // The visible text stays the accessible name.
    await expect(jump.evaluate((element) => element.textContent?.trim())).resolves.toMatch(
      /Jump to latest|Input needed/,
    );

    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      element.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    await expect
      .poll(() => jump.getAttribute("data-visible"), { timeout: 15_000 })
      .toBe("false");
    await expect(jump.getAttribute("aria-hidden")).resolves.toBe("true");
    await expect(jump.getAttribute("tabindex")).resolves.toBe("-1");
  });
});

describe("question fields", () => {
  it("removes the native fieldset frame from choice fields", async () => {
    const current = requirePage();
    await current.goto(`${BASE_URL}/inbox`);
    const fieldset = current.locator("fieldset.attention-choice-field").first();
    await fieldset.waitFor({ timeout: 15_000 });
    const style = await fieldset.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        borderWidth: computed.borderTopWidth,
        borderStyle: computed.borderTopStyle,
        padding: computed.paddingTop,
        margin: computed.marginTop,
      };
    });
    expect(style).toEqual({
      borderWidth: "0px",
      borderStyle: "none",
      padding: "0px",
      margin: "0px",
    });
  });
});

describe("login QR overlay", () => {
  it("focuses Cancel, traps Tab, closes on Escape, and returns focus to the opener", async () => {
    if (!browser) throw new Error("The accessibility E2E browser is not ready");
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      serviceWorkers: "block",
    });
    try {
      const login = await context.newPage();
      // The overlay only renders when the browser exposes the Barcode Detection
      // API and camera capture in a secure context. Both are stubbed; the
      // scanner loop and its abort path stay the real implementation.
      await login.addInitScript(() => {
        const stub = window as unknown as {
          BarcodeDetector: unknown;
          __qrTrackStopped: boolean;
        };
        stub.__qrTrackStopped = false;
        const stream = new MediaStream();
        const track = {
          stop() {
            stub.__qrTrackStopped = true;
          },
        };
        stream.getTracks = () => [track as unknown as MediaStreamTrack];
        stub.BarcodeDetector = class {
          async detect(): Promise<Array<{ rawValue: string }>> {
            return [];
          }
        };
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: { getUserMedia: async () => stream },
        });
        HTMLMediaElement.prototype.play = () => Promise.resolve();
      });
      await login.goto(BASE_URL);

      const opener = login.getByRole("button", { name: "Scan pairing QR" });
      await opener.waitFor({ timeout: 10_000 });
      await opener.click();

      const overlay = login.getByRole("dialog", { name: "Scan pairing QR code" });
      await overlay.waitFor({ timeout: 3_000 });
      await expect(
        overlay.evaluate(
          (node) => node instanceof HTMLDialogElement && node.matches(":modal"),
        ),
      ).resolves.toBe(true);
      await login.waitForFunction(
        () => document.activeElement?.textContent?.trim() === "Cancel",
      );

      // Tab and Shift+Tab stay inside the overlay.
      await login.keyboard.press("Tab");
      await expect(
        login.evaluate(() =>
          Boolean(
            document
              .querySelector(".qr-scan-overlay")
              ?.contains(document.activeElement),
          ),
        ),
      ).resolves.toBe(true);
      await login.keyboard.press("Shift+Tab");
      await expect(
        login.evaluate(() =>
          Boolean(
            document
              .querySelector(".qr-scan-overlay")
              ?.contains(document.activeElement),
          ),
        ),
      ).resolves.toBe(true);

      // The camera stream is live until the overlay closes.
      await expect(
        login.evaluate(
          () => (window as unknown as { __qrTrackStopped: boolean }).__qrTrackStopped,
        ),
      ).resolves.toBe(false);

      await login.keyboard.press("Escape");
      await overlay.waitFor({ state: "hidden", timeout: 3_000 });
      await login.waitForFunction(
        () => document.activeElement?.textContent?.trim() === "Scan pairing QR",
      );
      await login.waitForFunction(
        () => (window as unknown as { __qrTrackStopped: boolean }).__qrTrackStopped,
      );

      // Browser Back closes the overlay too, stops the camera, and leaves the
      // login screen in place.
      await login.waitForTimeout(100);
      await login.evaluate(() => {
        (window as unknown as { __qrTrackStopped: boolean }).__qrTrackStopped = false;
      });
      const loginUrl = login.url();
      await opener.click();
      await overlay.waitFor({ timeout: 3_000 });
      await login.goBack();
      await overlay.waitFor({ state: "hidden", timeout: 3_000 });
      expect(login.url()).toBe(loginUrl);
      await login.waitForFunction(
        () => document.activeElement?.textContent?.trim() === "Scan pairing QR",
      );
      await login.waitForFunction(
        () => (window as unknown as { __qrTrackStopped: boolean }).__qrTrackStopped,
      );
    } finally {
      await context.close();
    }
  });
});

describe("inline panel focus", () => {
  it("focuses the first provider field and restores focus to Add provider", async () => {
    const current = requirePage();
    await current.goto(`${BASE_URL}/providers`);
    const add = current.getByRole("button", { name: "+ Add provider" });
    await add.waitFor({ timeout: 15_000 });
    await add.click();

    const form = current.locator(".provider-form");
    await form.waitFor({ timeout: 3_000 });
    await current.waitForFunction(
      () => document.activeElement?.getAttribute("placeholder") === "desktop-opencode",
    );

    await form.getByRole("button", { name: "Cancel" }).click();
    await form.waitFor({ state: "hidden", timeout: 3_000 });
    await current.waitForFunction(
      () => document.activeElement?.textContent?.trim().startsWith("+ Add"),
    );
  });

  it("focuses the first new-session field and restores focus to its opener", async () => {
    const current = requirePage();
    await current.goto(`${BASE_URL}/sessions`);
    const opener = current.getByRole("button", { name: "New session" });
    await opener.waitFor({ timeout: 15_000 });
    await opener.click();

    const panel = current.locator(".new-session-panel");
    await panel.waitFor({ timeout: 3_000 });
    await current.waitForFunction(() => {
      const active = document.activeElement;
      return (
        active instanceof HTMLSelectElement &&
        document.querySelector(".new-session-panel")?.contains(active) === true
      );
    });

    await current.getByRole("button", { name: "Close new session" }).click();
    await panel.waitFor({ state: "hidden", timeout: 3_000 });
    await current.waitForFunction(
      () => document.activeElement?.textContent?.trim() === "New session",
    );
  });
});

describe("inbox live region", () => {
  const baseline = {
    id: "att_a11y_baseline",
    sessionRef: "desktop-opencode:ses_auth",
    type: "permission",
    priority: "blocking",
    title: "Allow the agent to push the branch?",
    summary: "shell · git push origin main",
    createdAt: Date.now(),
    actions: [
      { id: "approve_once", label: "Approve" },
      { id: "deny", label: "Deny" },
    ],
  };
  const blocking = {
    ...baseline,
    id: "att_a11y_blocking",
    title: "Deploy the release?",
    summary: "shell · deploy production",
  };
  const quiet = {
    ...baseline,
    id: "att_a11y_quiet",
    type: "unread",
    priority: "normal",
    title: "A background note",
  };

  async function serveAttention(
    responses: () => Array<Record<string, unknown>>,
  ): Promise<void> {
    const current = requirePage();
    await current.route("**/api/v1/attention*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({ json: { data: responses() } });
    });
  }

  it("stays silent for the first load and for non-blocking arrivals", async () => {
    const current = requirePage();
    let data: Array<Record<string, unknown>> = [baseline];
    await serveAttention(() => data);
    await current.goto(`${BASE_URL}/inbox`);
    await current.locator(".inbox-group").first().waitFor({ timeout: 15_000 });

    const region = current.locator(".page > span.sr-only");
    await expect(region.textContent()).resolves.toBe("");

    data = [baseline, quiet];
    const refreshed = current.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/attention") &&
        response.request().method() === "GET",
    );
    await current.getByRole("button", { name: "Refresh" }).click();
    await refreshed;
    // Wait for the new card so the silence is checked after the update landed.
    await current.getByText("A background note").waitFor({ timeout: 15_000 });
    await expect(region.textContent()).resolves.toBe("");
  });

  it("announces a blocking request that arrives after the first load", async () => {
    const current = requirePage();
    let data: Array<Record<string, unknown>> = [baseline];
    await serveAttention(() => data);
    await current.goto(`${BASE_URL}/inbox`);
    await current.locator(".inbox-group").first().waitFor({ timeout: 15_000 });

    const region = current.locator(".page > span.sr-only");
    await expect(region.textContent()).resolves.toBe("");

    data = [baseline, blocking];
    const refreshed = current.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/attention") &&
        response.request().method() === "GET",
    );
    await current.getByRole("button", { name: "Refresh" }).click();
    await refreshed;
    await current.waitForFunction(() =>
      Boolean(
        document
          .querySelector(".page > span.sr-only")
          ?.textContent?.includes("New blocking request"),
      ),
    );
    await expect(region.textContent()).resolves.toBe(
      "New blocking request: Deploy the release?",
    );
  });
});
