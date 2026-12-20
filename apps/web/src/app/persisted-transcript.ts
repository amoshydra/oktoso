import type { Message } from "@amoshydra/oktoso-contracts";

const DB_NAME = "oktoso-cache";
const DB_VERSION = 1;
const STORE = "transcripts";
const MAX_MESSAGES = 300;
/** Keep one stored transcript from crowding the origin's storage budget. */
const MAX_CHARS = 2_000_000;

export interface PersistedTranscript {
  messages: Message[];
  olderCursor: string | null;
  savedAt: number;
}

/**
 * Persistent, best-effort transcript cache.
 *
 * IndexedDB is optional: private modes and unsupported environments simply
 * behave like a cold start. The memory cache remains the synchronous paint
 * path; this only gives a reload something to show and an anchor (`after`) to
 * fetch the delta from.
 */
export async function readPersistedTranscript(
  sessionRef: string,
): Promise<PersistedTranscript | undefined> {
  const db = await openDB();
  if (!db) return undefined;
  try {
    return await new Promise((resolve) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).get(sessionRef);
      request.onsuccess = () => {
        const value = request.result as unknown;
        resolve(isPersistedTranscript(value) ? value : undefined);
      };
      request.onerror = () => resolve(undefined);
      transaction.onabort = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}

export async function writePersistedTranscript(
  sessionRef: string,
  value: { messages: Message[]; olderCursor: string | null },
): Promise<void> {
  const db = await openDB();
  if (!db) return;
  try {
    const trimmed = trimForStorage(value.messages, value.olderCursor);
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(
        {
          messages: trimmed.messages,
          olderCursor: trimmed.olderCursor,
          savedAt: Date.now(),
        } satisfies PersistedTranscript,
        sessionRef,
      );
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
  } catch {
    // Quota or storage errors must not affect the live transcript.
  }
}

export async function removePersistedTranscript(
  sessionRef: string,
): Promise<void> {
  const db = await openDB();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).delete(sessionRef);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
  } catch {
    // Ignore storage failures.
  }
}

export async function clearPersistedTranscripts(): Promise<void> {
  const db = await openDB();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
  } catch {
    // Ignore storage failures.
  }
}

function trimForStorage(
  messages: Message[],
  olderCursor: string | null,
): { messages: Message[]; olderCursor: string | null } {
  let kept = messages.length > MAX_MESSAGES ? messages.slice(-MAX_MESSAGES) : messages;
  let cursor = kept.length === messages.length ? olderCursor : null;
  if (estimateChars(kept) > MAX_CHARS) {
    let cut = 0;
    while (
      kept.length - cut > 1 &&
      estimateChars(kept.slice(cut)) > MAX_CHARS
    ) {
      cut = Math.min(kept.length - 1, cut + 25);
    }
    kept = kept.slice(cut);
    cursor = null;
  }
  return { messages: kept, olderCursor: cursor };
}

function estimateChars(messages: Message[]): number {
  try {
    return JSON.stringify(messages).length;
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

function isPersistedTranscript(value: unknown): value is PersistedTranscript {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    Array.isArray(record.messages) &&
    (record.olderCursor === null || typeof record.olderCursor === "string") &&
    typeof record.savedAt === "number"
  );
}

let dbPromise: Promise<IDBDatabase | undefined> | undefined;

function openDB(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === "undefined") return Promise.resolve(undefined);
  if (dbPromise) return dbPromise;
  const opened = new Promise<IDBDatabase | undefined>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
      request.onblocked = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  }).then((db) => {
    if (!db) dbPromise = undefined;
    return db;
  });
  dbPromise = opened;
  return opened;
}
