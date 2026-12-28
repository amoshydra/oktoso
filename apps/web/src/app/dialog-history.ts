import { useLayoutEffect, useRef } from "react";

/**
 * Modal surfaces are backed by a same-URL history entry while they are open.
 *
 * Native `<dialog>` elements already receive close requests from Escape and
 * Android's system Back button. Browsers that report Back as history
 * navigation (desktop browsers, iOS Safari, older WebViews) otherwise leave
 * the page behind the modal. Pushing a same-URL entry gives Back something to
 * pop so the open dialog can close instead of navigating the app underneath.
 *
 * Every entry stacks its token on the current entry's state. The app's router
 * ignores state it does not own, and a sentinel keeps the same history key so
 * closing a dialog does not look like a route change or reset scroll.
 */
const OVERLAY_STATE_KEY = "__oktosoOverlayStack";

type HistoryState = Record<string, unknown> & {
  [OVERLAY_STATE_KEY]?: unknown;
};

let overlaySequence = 0;

function readHistoryState(): HistoryState {
  const state = window.history.state as unknown;
  return state && typeof state === "object"
    ? { ...(state as HistoryState) }
    : {};
}

function readOverlayStack(): string[] {
  const value = readHistoryState()[OVERLAY_STATE_KEY];
  return Array.isArray(value)
    ? value.filter((token): token is string => typeof token === "string")
    : [];
}

function writeOverlayStack(stack: string[]): void {
  const state = readHistoryState();
  delete state[OVERLAY_STATE_KEY];
  const next =
    stack.length > 0 ? { ...state, [OVERLAY_STATE_KEY]: stack } : state;
  window.history.replaceState(next, "", window.location.href);
}

/**
 * Close a locally owned dialog on browser/Android Back.
 *
 * Pass `active = false` for dialogs whose open state is already owned by the
 * router (a URL query or history state): those entries are popped by the
 * router itself and must not gain a second history entry.
 */
export function useDialogBack(active: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!active) return;
    const token = `dialog:${++overlaySequence}`;
    const state = readHistoryState();
    const stack = readOverlayStack();
    window.history.pushState(
      { ...state, [OVERLAY_STATE_KEY]: [...stack, token] },
      "",
      window.location.href,
    );

    let listening = true;
    const onPopState = () => {
      if (!listening) return;
      if (readOverlayStack().includes(token)) return;
      listening = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPopState);

    return () => {
      window.removeEventListener("popstate", onPopState);
      if (!listening) return;
      listening = false;
      const current = readOverlayStack();
      if (!current.includes(token)) return;
      if (current[current.length - 1] === token) {
        // Remove the sentinel we pushed. The browser stays on the route
        // underneath because both entries point at the same URL.
        window.history.back();
        return;
      }
      // A child dialog is still open above this one. Keep its entry and drop
      // only this token; the child close unwinds the remaining entry.
      writeOverlayStack(current.filter((entry) => entry !== token));
    };
  }, [active]);
}
