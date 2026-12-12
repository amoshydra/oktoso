/**
 * Opaque offset cursor shared by adapters that paginate a list themselves.
 *
 * Clients treat cursors as opaque strings. A provider with a native cursor
 * should pass that cursor through instead of using this helper.
 */
export function encodeOffsetCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ v: 1, offset }), "utf8").toString(
    "base64url",
  );
}

export function decodeOffsetCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { v?: unknown; offset?: unknown };
    return parsed.v === 1 && typeof parsed.offset === "number"
      ? Math.max(0, parsed.offset)
      : 0;
  } catch {
    return 0;
  }
}
