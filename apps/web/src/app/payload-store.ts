import { useSyncExternalStore } from "react";

export interface PayloadRequest {
  /** Changes on every open so the reader resets its scroll position. */
  id: number;
  title: string;
  meta: string;
  text: string;
  language?: string;
}

let current: PayloadRequest | null = null;
let sequence = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * One full-screen reader for code, JSON, and large message text. Payload stubs
 * open here instead of mounting their bytes inside the transcript.
 */
export function openPayload(request: Omit<PayloadRequest, "id">): void {
  current = { ...request, id: ++sequence };
  emit();
}

export function closePayload(): void {
  if (!current) return;
  current = null;
  emit();
}

export function getPayloadRequest(): PayloadRequest | null {
  return current;
}

export function subscribePayload(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePayloadRequest(): PayloadRequest | null {
  return useSyncExternalStore(
    subscribePayload,
    getPayloadRequest,
    getPayloadRequest,
  );
}
