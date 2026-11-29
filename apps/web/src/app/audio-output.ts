import { useEffect, useSyncExternalStore } from "react";

export type HeadphoneStatus = "detected" | "none" | "unknown" | "unsupported";

export interface HeadphoneState {
  status: HeadphoneStatus;
  label?: string;
}

const HEADPHONE_LABEL =
  /head(?:phone|set)|ear(?:phone|bud)|airpod|buds|bluetooth/i;

export function isHeadphoneLabel(label: string): boolean {
  return HEADPHONE_LABEL.test(label);
}

let state: HeadphoneState = { status: "unknown" };
let started = false;
const listeners = new Set<() => void>();

function emit(next: HeadphoneState): void {
  state = next;
  for (const listener of listeners) listener();
}

async function refresh(): Promise<HeadphoneState> {
  const media = navigator.mediaDevices;
  if (!media?.enumerateDevices) {
    emit({ status: "unsupported" });
    return state;
  }
  try {
    const devices = await media.enumerateDevices();
    const audio = devices.filter(
      (device) =>
        device.kind === "audioinput" || device.kind === "audiooutput",
    );
    const labeled = audio.filter((device) => device.label.trim());
    if (labeled.length === 0) {
      emit({ status: "unknown" });
      return state;
    }
    const match = labeled.find((device) =>
      isHeadphoneLabel(device.label),
    );
    emit(
      match
        ? { status: "detected", label: match.label }
        : { status: "none" },
    );
    return state;
  } catch {
    emit({ status: "unknown" });
    return state;
  }
}

function ensureStarted(): void {
  if (started) return;
  started = true;
  const media = navigator.mediaDevices;
  if (!media?.enumerateDevices) {
    emit({ status: "unsupported" });
    return;
  }
  media.addEventListener("devicechange", () => {
    void refresh();
  });
  void refresh();
}

/**
 * Device labels are hidden until the page has microphone permission. This
 * asks for it on an explicit user action, then re-probes and releases the
 * microphone immediately.
 */
export async function checkForHeadphones(): Promise<HeadphoneState> {
  const media = navigator.mediaDevices;
  if (!media?.getUserMedia) {
    emit({ status: "unsupported" });
    return state;
  }
  try {
    const stream = await media.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
  } catch {
    emit({ status: "unknown" });
    return state;
  }
  return refresh();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ensureStarted();
  return () => listeners.delete(listener);
}

function snapshot(): HeadphoneState {
  return state;
}

export function useHeadphones(): HeadphoneState {
  useEffect(() => {
    ensureStarted();
  }, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
