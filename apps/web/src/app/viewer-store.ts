import { useSyncExternalStore } from "react";

export type ViewerKind = "diagram" | "image" | "table";

export interface ViewerArtifactNav {
  index: number;
  total: number;
  meta: string;
  onPrev?: () => void;
  onNext?: () => void;
  onLocate?: () => void;
}

export interface ViewerImageNavigation {
  index: number;
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
}

export interface ViewerRequest {
  /** Changes on every open so the surface resets its pan and zoom. */
  id: number;
  kind: ViewerKind;
  title: string;
  /** Sanitized SVG markup for a rendered diagram. */
  svg?: string;
  /** Loaded image source, usually a blob or ticket URL. */
  src?: string;
  alt?: string;
  /** Sanitized table markup. */
  html?: string;
  /** Session artifact navigation and context, when opened from the artifacts panel. */
  artifact?: ViewerArtifactNav;
  /** Image sequence navigation when opened from an activity image group. */
  navigation?: ViewerImageNavigation;
}

let current: ViewerRequest | null = null;
let sequence = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * One full-screen media surface for the whole app. Diagrams, images, and wide
 * tables all open here, so the pan and zoom model, focus handling, and Escape
 * behavior cannot drift between them.
 */
export function openViewer(request: Omit<ViewerRequest, "id">): void {
  current = { ...request, id: ++sequence };
  emit();
}

export function closeViewer(): void {
  if (!current) return;
  current = null;
  emit();
}

export function getViewerRequest(): ViewerRequest | null {
  return current;
}

export function subscribeViewer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useViewerRequest(): ViewerRequest | null {
  return useSyncExternalStore(subscribeViewer, getViewerRequest, getViewerRequest);
}
