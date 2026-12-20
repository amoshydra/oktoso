import { brotliCompress, constants, gzip } from "node:zlib";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";

/** Below this size the framing and headers cost more than the saved bytes. */
const MIN_COMPRESS_BYTES = 1_024;
/** One year: every `/assets/` file is content-hashed by Vite. */
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

const COMPRESSIBLE_TYPE =
  /^(?:text\/(?!event-stream)|application\/(?:json|javascript|xml|xhtml\+xml|manifest\+json|ld\+json)|image\/svg\+xml)/i;

type Encoding = "br" | "gzip";

/** Negotiate the smallest encoding the client accepts, honouring explicit `q=0`. */
export function negotiateEncoding(header: string | undefined): Encoding | undefined {
  if (!header) return undefined;
  const ranks = new Map<string, number>();
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    if (!name) continue;
    const qParam = params
      .map((param) => param.trim())
      .find((param) => param.startsWith("q="));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    ranks.set(name.trim(), Number.isFinite(q) ? q : 0);
  }
  const accepted = (name: string) =>
    ranks.has(name) ? (ranks.get(name) ?? 0) > 0 : (ranks.get("*") ?? 0) > 0;
  if (accepted("br")) return "br";
  if (accepted("gzip")) return "gzip";
  return undefined;
}

export function responseCompression(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();

    if (c.req.method === "GET" || c.req.method === "HEAD") {
      if (
        c.req.path.startsWith("/assets/") &&
        c.res.status === 200 &&
        !c.res.headers.has("cache-control")
      ) {
        const headers = new Headers(c.res.headers);
        headers.set("Cache-Control", IMMUTABLE_CACHE);
        c.res = new Response(c.res.body, {
          status: c.res.status,
          statusText: c.res.statusText,
          headers,
        });
      }
    }

    if (c.req.method === "HEAD") return;
    const res = c.res;
    if (res.status === 204 || res.status === 304 || !res.body) return;
    const contentType = res.headers.get("content-type") ?? "";
    if (!COMPRESSIBLE_TYPE.test(contentType)) return;
    if (res.headers.has("content-encoding")) return;
    const encoding = negotiateEncoding(c.req.header("accept-encoding"));
    if (!encoding) return;

    const declaredLength = Number(res.headers.get("content-length") ?? "0");
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > 0 &&
      declaredLength < MIN_COMPRESS_BYTES
    ) {
      return;
    }

    const raw = Buffer.from(await res.arrayBuffer());
    const rawBody = new Uint8Array(raw);
    if (raw.byteLength < MIN_COMPRESS_BYTES) {
      // Put the body back for the caller; it was only read to check its size.
      c.res = new Response(rawBody, {
        status: res.status,
        statusText: res.statusText,
        headers: new Headers(res.headers),
      });
      // Hono's c.res setter merges the previous response headers back over
      // the new response. Restore the true length after that merge.
      c.res.headers.set("Content-Length", String(raw.byteLength));
      return;
    }

    const compressed = await compress(raw, encoding);
    if (compressed.byteLength >= raw.byteLength) {
      c.res = new Response(rawBody, {
        status: res.status,
        statusText: res.statusText,
        headers: new Headers(res.headers),
      });
      c.res.headers.set("Content-Length", String(raw.byteLength));
      return;
    }

    c.res = new Response(new Uint8Array(compressed), {
      status: res.status,
      statusText: res.statusText,
      headers: new Headers(res.headers),
    });
    // Set these after c.res assignment: the setter copies old response headers
    // (including a stale Content-Length from serveStatic) back over the new one.
    c.res.headers.set("Content-Encoding", encoding);
    c.res.headers.set("Content-Length", String(compressed.byteLength));
    const vary = c.res.headers.get("vary");
    if (!vary) c.res.headers.set("Vary", "Accept-Encoding");
    else if (!/\baccept-encoding\b/i.test(vary)) {
      c.res.headers.set("Vary", `${vary}, Accept-Encoding`);
    }
  };
}

function compress(body: Buffer, encoding: Encoding): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const done = (error: Error | null, result: Buffer) => {
      if (error) reject(error);
      else resolve(result);
    };
    if (encoding === "br") {
      brotliCompress(
        body,
        { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } },
        done,
      );
    } else {
      gzip(body, done);
    }
  });
}
