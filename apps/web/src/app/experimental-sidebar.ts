import { useSyncExternalStore } from "react";

export type SidebarExperiment = "off" | "a" | "b" | "c";

const STORAGE_KEY = "oktoso-experimental-sidebar";
const listeners = new Set<() => void>();

function read(): SidebarExperiment {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "a" || value === "b" || value === "c" ? value : "off";
  } catch {
    return "off";
  }
}

let current = typeof window === "undefined" ? "off" : read();

export function setSidebarExperiment(value: SidebarExperiment): void {
  current = value;
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // A blocked storage write must not break the experiment toggle.
  }
  for (const listener of listeners) listener();
}

export function getSidebarExperiment(): SidebarExperiment {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSidebarExperiment(): SidebarExperiment {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    current = read();
    for (const listener of listeners) listener();
  });
}
