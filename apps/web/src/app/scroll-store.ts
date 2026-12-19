const PREFIX = "oktoso:scroll:";
const readers = new Set<() => void>();

function storageKey(entryKey: string, name: string): string {
  return `${PREFIX}${entryKey}:${name}`;
}

export function readScroll(
  entryKey: string,
  name: string,
): number | undefined {
  try {
    const value = sessionStorage.getItem(storageKey(entryKey, name));
    if (value === null) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function writeScroll(
  entryKey: string,
  name: string,
  value: number,
): void {
  try {
    sessionStorage.setItem(storageKey(entryKey, name), String(Math.max(0, value)));
  } catch {
    // Session storage can be unavailable in private or restricted browsers.
  }
}

export interface ScrollAnchor {
  key: string;
  /** Viewport top relative to the row's top (may be negative above the row). */
  delta: number;
}

function anchorKey(entryKey: string, name: string): string {
  return `${storageKey(entryKey, name)}:anchor`;
}

export function readScrollAnchor(
  entryKey: string,
  name: string,
): ScrollAnchor | undefined {
  try {
    const raw = sessionStorage.getItem(anchorKey(entryKey, name));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { key?: unknown; delta?: unknown };
    if (typeof parsed.key !== "string" || !parsed.key) return undefined;
    if (typeof parsed.delta !== "number" || !Number.isFinite(parsed.delta)) {
      return undefined;
    }
    return { key: parsed.key, delta: parsed.delta };
  } catch {
    return undefined;
  }
}

export function writeScrollAnchor(
  entryKey: string,
  name: string,
  anchor: ScrollAnchor,
): void {
  try {
    sessionStorage.setItem(
      anchorKey(entryKey, name),
      JSON.stringify({ key: anchor.key, delta: anchor.delta }),
    );
  } catch {
    // Session storage can be unavailable in private or restricted browsers.
  }
}

export function registerScrollReader(reader: () => void): () => void {
  readers.add(reader);
  return () => {
    readers.delete(reader);
  };
}

/**
 * Persist every mounted scroll region before the history entry changes.
 *
 * Scroll events are throttled, so a fast scroll followed immediately by a
 * navigation can otherwise lose the last few pixels.
 */
export function saveActiveScrolls(): void {
  for (const reader of readers) reader();
}
