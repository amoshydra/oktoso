import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../domain/errors";
import type { SessionService } from "../../services/session-service";
import type { AppEnv } from "../types";
import { registerFileRoutes } from "./files";

function stream(body: string, contentType: string) {
  const bytes = new TextEncoder().encode(body);
  return {
    status: 200 as const,
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    contentType,
    contentLength: bytes.length,
    totalBytes: bytes.length,
  };
}

describe("exact preview tickets", () => {
  it("serves the recorded HTML and its recorded sibling assets only", async () => {
    const html =
      '<!doctype html><h1>Exact report</h1><script type="module" src="/assets/app.js"></script>';
    const script = 'document.querySelector("h1").textContent = "Ran";';
    const openFile = vi.fn(async (_ref: string, path: string) => {
      if (path === "/tmp/records/report.html") {
        return stream(html, "text/html");
      }
      if (path === "/tmp/records/assets/app.js") {
        return stream(script, "text/javascript");
      }
      throw new Error(`unexpected read ${path}`);
    });
    const sessions = {
      fileTarget: vi.fn(async (_ref: string, path: string) => ({
        absolute: path,
        root: "/tmp/records",
        path: "report.html",
        exact: true,
      })),
      previewArtifacts: vi.fn(async () => ["report.html", "assets/app.js"]),
      openFile,
    } as unknown as SessionService;

    const app = new Hono<AppEnv>();
    app.onError((error, c) => {
      const status = error instanceof AppError ? error.status : 500;
      return c.json({ error: error instanceof Error ? error.message : "error" }, status as 400);
    });
    registerFileRoutes(app, sessions);
    const ref = encodeURIComponent("test:ref");
    const ticketResponse = await app.request(
      `/api/v1/sessions/${ref}/preview?path=${encodeURIComponent("/tmp/records/report.html")}`,
    );
    expect(ticketResponse.status).toBe(200);
    const { url } = (await ticketResponse.json()) as { url: string };

    const frame = await app.request(url);
    expect(frame.status).toBe(200);
    expect(frame.headers.get("content-security-policy")).toContain(
      "script-src 'self' 'unsafe-inline'",
    );
    expect(frame.headers.get("access-control-allow-origin")).toBeNull();
    const body = await frame.text();
    const assetURL = url.replace(/[^/]+$/, "assets/app.js");
    expect(body).toContain(assetURL);

    const asset = await app.request(assetURL);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(await asset.text()).toBe(script);

    const denied = await app.request(url.replace(/[^/]+$/, "secret.txt"));
    expect(denied.status).toBe(400);
    expect(openFile).not.toHaveBeenCalledWith("test:ref", "/tmp/records/secret.txt");
  });
});
