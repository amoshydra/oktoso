import { useSyncExternalStore } from "react";

const AUTO_SPEAK_KEY = "oktoso-auto-speak-headphones";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(AUTO_SPEAK_KEY) === "true";
  } catch {
    return false;
  }
}

let enabled = read();

export function setAutoSpeak(value: boolean): void {
  enabled = value;
  try {
    localStorage.setItem(AUTO_SPEAK_KEY, String(value));
  } catch {
    // A blocked storage area still keeps the in-memory value.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): boolean {
  return enabled;
}

export function useAutoSpeak(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
