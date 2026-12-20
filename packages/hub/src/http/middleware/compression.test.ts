import { Hono } from "hono";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { negotiateEncoding, responseCompression } from "./compression";

function app() {
  const server = new Hono();
  server.use("*", responseCompression());
  server.get("/api/data", (c) =>
    c.json({ text: "the quick brown fox jumps over the lazy dog. ".repeat(100) }),
  );
  server.get("/api/small", (c) => c.json({ ok: true }));
  server.get("/api/events", (c) =>
    new Response("data: hello\n\n", {
      headers: { "content-type": "text/event-stream" },
    }),
  );
  server.get("/assets/app.js", () =>
    new Response("console.log('hello');\n".repeat(120), {
      headers: { "content-type": "text/javascript" },
    }),
  );
  server.get("/streamed", (c) => {
    const body = "streamed text\n".repeat(200);
    c.header("Content-Type", "text/plain; charset=utf-8");
    c.header("Content-Length", String(body.length));
    return c.body(body);
  });
  return server;
}

describe("responseCompression", () => {
  it("negotiates br before gzip and respects explicit refusal", () => {
    expect(negotiateEncoding("gzip, br")).toBe("br");
    expect(negotiateEncoding("gzip")).toBe("gzip");
    expect(negotiateEncoding("br;q=0, gzip;q=0.5")).toBe("gzip");
    expect(negotiateEncoding("br;q=0, gzip;q=0")).toBeUndefined();
    expect(negotiateEncoding("*")).toBe("br");
    expect(negotiateEncoding(undefined)).toBeUndefined();
  });

  it("gzip-compresses large JSON responses", async () => {
    const response = await app().request("/api/data", {
      headers: { "accept-encoding": "gzip" },
    });
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("vary")).toContain("Accept-Encoding");
    const decoded = JSON.parse(
      gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"),
    ) as { text: string };
    expect(decoded.text.length).toBeGreaterThan(4_000);
  });

  it("brotli-compresses when the client accepts br", async () => {
    const response = await app().request("/api/data", {
      headers: { "accept-encoding": "br, gzip" },
    });
    expect(response.headers.get("content-encoding")).toBe("br");
    const decoded = JSON.parse(
      brotliDecompressSync(Buffer.from(await response.arrayBuffer())).toString(
        "utf8",
      ),
    ) as { text: string };
    expect(decoded.text.length).toBeGreaterThan(4_000);
  });

  it("leaves small bodies and event streams uncompressed", async () => {
    const small = await app().request("/api/small", {
      headers: { "accept-encoding": "gzip" },
    });
    expect(small.headers.get("content-encoding")).toBeNull();
    expect(await small.json()).toEqual({ ok: true });

    const events = await app().request("/api/events", {
      headers: { "accept-encoding": "gzip" },
    });
    expect(events.headers.get("content-encoding")).toBeNull();
    expect(await events.text()).toBe("data: hello\n\n");
  });

  it("replaces a pre-set Content-Length with the compressed length", async () => {
    const response = await app().request("/streamed", {
      headers: { "accept-encoding": "br" },
    });
    expect(response.headers.get("content-encoding")).toBe("br");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Number(response.headers.get("content-length"))).toBe(bytes.byteLength);
    expect(
      brotliDecompressSync(Buffer.from(bytes)).toString("utf8"),
    ).toBe("streamed text\n".repeat(200));
  });

  it("marks hashed assets immutable", async () => {
    const response = await app().request("/assets/app.js", {
      headers: { "accept-encoding": "gzip" },
    });
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(response.headers.get("content-encoding")).toBe("gzip");
  });
});
