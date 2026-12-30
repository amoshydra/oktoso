import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { z } from "zod";
import type { Context, Hono } from "hono";
import type { ProviderResourceOpen } from "@amoshydra/oktoso-providers";
import type { SessionService } from "../../services/session-service";
import type { AppEnv } from "../types";
import { badRequest, notFound } from "../../domain/errors";
import {
  applyRange,
  forwardedRange,
  notSatisfiableHeaders,
  openedResourceHeaders,
  rangeHeaders,
  resourceHeaders,
  safeContentType,
} from "../resource-response";

const MAX_PATH_LENGTH = 1024;
const TICKET_TTL_MS = 10 * 60 * 1_000;
const MAX_TICKETS = 100;

const zResolveFileQuery = z.object({
  path: z.string().min(1).max(MAX_PATH_LENGTH),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  filter: z.string().max(200).optional(),
});

interface PreviewTicket {
  ref: string;
  base: string;
  name?: string;
  exact?: boolean;
  /** Recorded artifacts relative to base, allowed alongside an exact file. */
  assets?: Set<string>;
  expiresAt: number;
}

/**
 * Content types a preview frame may render. The provider often reports HTML
 * and CSS as text/plain, so the extension is the reliable signal.
 */
const PREVIEW_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  pdf: "application/pdf",
};

function extension(path: string): string {
  const name = path.split("/").filter(Boolean).at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function previewContentType(path: string, reported?: string): string {
  return PREVIEW_TYPES[extension(path)] ?? safeContentType(reported);
}

/**
 * The frame is sandboxed by the client (allow-scripts, no same-origin), so
 * inline scripts run in an opaque origin. The CSP keeps that frame from
 * reaching the hub API or loading external scripts while still allowing the
 * inline report scripts, styles, and images that generated HTML normally uses.
 */
const FRAME_CSP =
  "default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline' *; " +
  "script-src 'self' 'unsafe-inline'; font-src * data:; media-src * data: blob:; " +
  "connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'self'; " +
  "base-uri 'none'; form-action 'none'";

const ASSET_CSP = "default-src 'none'; sandbox";

const REWRITE_HTML_MAX_BYTES = 5 * 1024 * 1024;
const REWRITE_CSS_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Root-relative assets in a built HTML file point at the app root. In the
 * ticket directory they live under the ticket prefix, so move `/assets/x` to
 * `/preview/:ticket/assets/x`; protocol-relative and absolute URLs stay.
 */
function rewritePreviewHtml(html: string, ticket: string): string {
  const prefix = `/preview/${encodeURIComponent(ticket)}/`;
  return html.replace(/<[a-z][^>]*>/gi, (tag) =>
    tag.replace(
      /\b(src|href|poster)=(["'])\/(?!\/)(?!preview\/)/gi,
      (_match, name: string, quote: string) => `${name}=${quote}${prefix}`,
    ),
  );
}

function rewritePreviewCss(css: string, ticket: string): string {
  const prefix = `/preview/${encodeURIComponent(ticket)}/`;
  return css
    .replace(
      /url\((["']?)\/(?!\/)(?!preview\/)/gi,
      (_match, quote: string) => `url(${quote}${prefix}`,
    )
    .replace(
      /(@import\s+)(["'])\/(?!\/)(?!preview\/)/gi,
      (_match, atRule: string, quote: string) => `${atRule}${quote}${prefix}`,
    );
}

/**
 * Read a file from a session's working directory.
 *
 * The provider resolves the path, so the hub stays out of the provider's
 * filesystem. `SessionService.readFile` jails the path to the session
 * directory before it leaves the hub.
 */
export function registerFileRoutes(
  app: Hono<AppEnv>,
  sessions: SessionService,
): void {
  const tickets = new Map<string, PreviewTicket>();

  const prune = () => {
    const now = Date.now();
    for (const [id, ticket] of tickets) {
      if (ticket.expiresAt <= now) tickets.delete(id);
    }
    while (tickets.size > MAX_TICKETS) {
      const oldest = tickets.keys().next().value;
      if (oldest === undefined) break;
      tickets.delete(oldest);
    }
  };

  app.get("/api/v1/sessions/:ref/files/roots", async (c) => {
    return c.json({ data: await sessions.fileRoots(c.req.param("ref")) });
  });

  app.get("/api/v1/sessions/:ref/files/resolve", async (c) => {
    const parsed = zResolveFileQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid file resolution query", {
        issues: parsed.error.issues,
      });
    }
    return c.json({
      data: await sessions.resolveFile(c.req.param("ref"), parsed.data.path, {
        ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit }),
        ...(parsed.data.filter ? { filter: parsed.data.filter } : {}),
      }),
    });
  });

  app.get("/api/v1/sessions/:ref/files", async (c) => {
    const path = c.req.query("path");
    if (!path) throw badRequest("A file path is required");
    if (path.length > MAX_PATH_LENGTH) {
      throw badRequest("The file path is too long");
    }

    const opened = applyRange(
      await sessions.openFile(c.req.param("ref"), path, {
        ...forwardedRange(c.req.header("range")),
        signal: c.req.raw.signal,
      }),
      c.req.header("range"),
    );
    return relay(c, opened);
  });

  /**
   * Issue a short-lived, path-scoped URL for an HTML preview.
   *
   * The frame has to load its own relative assets (maps, styles, scripts), and
   * those subresource requests cannot carry the hub bearer token. A ticket puts
   * the capability in the path, so `maps/seoul.png` resolves under the same
   * ticket and the provider's directory stays readable for ten minutes.
   */
  app.get("/api/v1/sessions/:ref/preview", async (c) => {
    const path = c.req.query("path");
    if (!path) throw badRequest("A file path is required");
    if (path.length > MAX_PATH_LENGTH) {
      throw badRequest("The file path is too long");
    }

    const ref = c.req.param("ref");
    const target = await sessions.fileTarget(ref, path);
    const directory = posix.dirname(target.absolute);
    const id = randomUUID();
    prune();
    const assets = target.exact
      ? new Set(
          await sessions.previewArtifacts(ref, directory).catch(() => []),
        )
      : undefined;
    tickets.set(id, {
      ref,
      base: directory,
      ...(target.exact
        ? {
            name: posix.basename(target.absolute),
            exact: true,
            ...(assets ? { assets } : {}),
          }
        : {}),
      expiresAt: Date.now() + TICKET_TTL_MS,
    });
    return c.json({
      url: `/preview/${id}/${encodeURIComponent(posix.basename(target.absolute))}`,
      expiresAt: Date.now() + TICKET_TTL_MS,
    });
  });

  app.get("/preview/:ticket/*", async (c) => {
    const ticket = tickets.get(c.req.param("ticket"));
    if (!ticket || ticket.expiresAt <= Date.now()) {
      throw notFound("This preview link has expired");
    }

    const prefix = `/preview/${c.req.param("ticket")}/`;
    let requested: string;
    try {
      requested = decodeURIComponent(c.req.path.slice(prefix.length));
    } catch {
      throw badRequest("The file path is malformed");
    }
    if (!requested || requested.length > MAX_PATH_LENGTH) {
      throw badRequest("A file path is required");
    }

    if (
      ticket.exact &&
      requested !== ticket.name &&
      !ticket.assets?.has(requested)
    ) {
      throw badRequest("This preview only serves the recorded files");
    }
    const joined = posix.normalize(posix.join(ticket.base, requested));
    if (
      joined.startsWith("..") ||
      (ticket.base !== "" &&
        joined !== ticket.base &&
        !joined.startsWith(`${ticket.base}/`))
    ) {
      throw badRequest("The file path escapes the preview");
    }

    const resource = await sessions.openFile(ticket.ref, joined, {
      ...forwardedRange(c.req.header("range")),
      signal: c.req.raw.signal,
    });
    const opened = applyRange(resource, c.req.header("range"));
    if (opened.status === 416) return relay(c, opened);

    const contentType = previewContentType(joined, opened.contentType);
    const headers = resourceHeaders(
      {
        ...opened,
        // Keep the charset for the browser but pass the bare type so the file
        // renders inline.
        contentType: contentType.split(";")[0]!.trim(),
      },
      { openInTab: true },
    );
    headers["Content-Type"] = contentType;
    const isHtml = contentType.startsWith("text/html");
    const isCss = contentType.startsWith("text/css");
    headers["Content-Security-Policy"] = isHtml ? FRAME_CSP : ASSET_CSP;
    headers["X-Frame-Options"] = "SAMEORIGIN";
    headers["Cache-Control"] = "private, max-age=60";
    // Module scripts and fetch run in an opaque sandboxed origin, so their
    // ticket-scoped asset requests need a CORS grant to be readable. The HTML
    // document itself is not a fetchable asset.
    if (!isHtml) headers["Access-Control-Allow-Origin"] = "*";
    if (
      isHtml &&
      opened.status === 200 &&
      typeof opened.totalBytes === "number" &&
      opened.totalBytes <= REWRITE_HTML_MAX_BYTES
    ) {
      const html = await new Response(opened.stream).text();
      const rewritten = rewritePreviewHtml(html, c.req.param("ticket"));
      return c.body(rewritten, 200, {
        ...headers,
        "Content-Length": String(new TextEncoder().encode(rewritten).byteLength),
      });
    }
    if (
      isCss &&
      opened.status === 200 &&
      typeof opened.totalBytes === "number" &&
      opened.totalBytes <= REWRITE_CSS_MAX_BYTES
    ) {
      const css = await new Response(opened.stream).text();
      const rewritten = rewritePreviewCss(css, c.req.param("ticket"));
      return c.body(rewritten, 200, {
        ...headers,
        "Content-Length": String(new TextEncoder().encode(rewritten).byteLength),
      });
    }
    return c.body(opened.stream, opened.status, {
      ...headers,
      ...rangeHeaders(opened),
    });
  });
}

/**
 * Relay a provider response. Headers come from the resource, so a 206 keeps the
 * provider's `Content-Range` instead of recomputing it.
 */
function relay(c: Context<AppEnv>, opened: ProviderResourceOpen) {
  if (opened.status === 416) {
    return c.body(null, 416, notSatisfiableHeaders(opened.totalBytes));
  }
  return c.body(
    opened.stream,
    opened.status,
    openedResourceHeaders(opened, { openInTab: true }),
  );
}
