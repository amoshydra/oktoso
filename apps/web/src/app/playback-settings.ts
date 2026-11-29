import { useSyncExternalStore } from "react";

const AUTO_SPEAK_KEY = "oktoso-auto-speak-headphones";
const LOADING_CUE_KEY = "oktoso-loading-cue";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(AUTO_SPEAK_KEY) === "true";
  } catch {
    return false;
  }
}

function readLoadingCue(): boolean {
  try {
    return localStorage.getItem(LOADING_CUE_KEY) !== "false";
  } catch {
    return true;
  }
}

let enabled = read();
let loadingCue = readLoadingCue();

export function setAutoSpeak(value: boolean): void {
  enabled = value;
  try {
    localStorage.setItem(AUTO_SPEAK_KEY, String(value));
  } catch {
    // A blocked storage area still keeps the in-memory value.
  }
  for (const listener of listeners) listener();
}

export function setLoadingCue(value: boolean): void {
  loadingCue = value;
  try {
    localStorage.setItem(LOADING_CUE_KEY, String(value));
  } catch {
    // A blocked storage area still keeps the in-memory value.
  }
  for (const listener of listeners) listener();
}

export function isLoadingCueEnabled(): boolean {
  return loadingCue;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): boolean {
  return enabled;
}

function loadingSnapshot(): boolean {
  return loadingCue;
}

export function useAutoSpeak(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useLoadingCue(): boolean {
  return useSyncExternalStore(subscribe, loadingSnapshot, loadingSnapshot);
}
