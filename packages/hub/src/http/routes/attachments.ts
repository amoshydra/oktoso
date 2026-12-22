import type { Context, Hono } from "hono";
import type { ProviderRegistry } from "../../services/provider-registry";
import type { AttachmentStore } from "../../services/attachment-store";
import type {
  ProviderAdapter,
  ProviderResourceOpen,
} from "@amoshydra/oktoso-providers";
import type { AppEnv } from "../types";
import { badRequest, notFound, notImplemented } from "../../domain/errors";
import {
  applyRange,
  forwardedRange,
  mediaMaxBytes,
  notSatisfiableHeaders,
  openBufferedResource,
  openedResourceHeaders,
} from "../resource-response";

const MAX_URL_LENGTH = 4096;
/** The provider must answer quickly; the body is streamed after that. */
const HEADER_TIMEOUT_MS = 20_000;

export function registerAttachmentRoutes(
  app: Hono<AppEnv>,
  registry: ProviderRegistry,
  store: AttachmentStore,
): void {
  app.post("/api/v1/attachments", async (c) => {
    const body = await c.req.parseBody().catch(() => undefined);
    if (!body) throw badRequest("A multipart file body is required");
    const file = body.file;
    if (!(file instanceof File)) {
      throw badRequest("A file is required");
    }
    if (file.size === 0) {
      throw badRequest("The attachment is empty");
    }
    const attachment = await store.stage({
      name: file.name || "Attachment",
      mimeType: file.type || "application/octet-stream",
      data: new Uint8Array(await file.arrayBuffer()),
    });
    return c.json({ data: attachment }, 201);
  });

  app.delete("/api/v1/attachments/:id", async (c) => {
    await store.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/v1/media/:id", async (c) => {
    const { data, mimeType } = await store.readMedia(c.req.param("id"));
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": mimeType,
      "Content-Length": String(data.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
  });

  app.get("/api/v1/attachments", async (c) => {
    const providerID = c.req.query("provider");
    const url = c.req.query("url");
    if (!providerID || !url) {
      throw badRequest("provider and url are required");
    }
    if (url.length > MAX_URL_LENGTH) {
      throw badRequest("Attachment URL is too long");
    }

    const adapter = registry.adapter(providerID);
    if (!adapter) throw notFound("Provider not found");
    if (!adapter.readResource) {
      throw notImplemented("This provider does not expose attachments");
    }

    const cap = mediaMaxBytes(url);
    const opened = applyRange(
      await openAttachment(adapter, url, c, cap),
      c.req.header("range"),
    );
    if (opened.status === 416) {
      return c.body(null, 416, notSatisfiableHeaders(opened.totalBytes));
    }
    return c.body(
      opened.stream,
      opened.status,
      openedResourceHeaders(opened),
    );
  });
}

/**
 * Open the provider resource, preferring the streaming path.
 *
 * The timeout covers the provider's answer only. A media body outlives it,
 * otherwise a video longer than twenty seconds would be cut off mid-stream.
 */
async function openAttachment(
  adapter: ProviderAdapter,
  url: string,
  c: Context<AppEnv>,
  cap: number | undefined,
): Promise<ProviderResourceOpen> {
  const options = {
    ...(cap === undefined ? {} : { maxBytes: cap }),
    ...forwardedRange(c.req.header("range")),
  };
  if (!adapter.openResource) {
    if (!adapter.readResource) {
      throw notImplemented("This provider does not expose attachments");
    }
    const resource = await adapter.readResource(
      url,
      AbortSignal.timeout(HEADER_TIMEOUT_MS),
      options,
    );
    return openBufferedResource(resource, c.req.header("range"));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEADER_TIMEOUT_MS);
  (timer as { unref?: () => void }).unref?.();
  try {
    const signal = AbortSignal.any([controller.signal, c.req.raw.signal]);
    return await adapter.openResource(url, signal, options);
  } finally {
    clearTimeout(timer);
  }
}
