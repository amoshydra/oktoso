import { useEffect, useRef } from "react";

/** Wait for this much quiet after the last session event. */
export const SESSION_SETTLE_MS = 1200;
/** Never let a continuous stream starve the list for longer than this. */
export const SESSION_MAX_WAIT_MS = 8000;

/**
 * The delay before the next settle refresh. It is the quieter of the settle
 * window and the time left in the max-wait window, so a long run still gets a
 * bounded refresh without letting every event restart the clock forever.
 */
export function nextSettleDelay(
  now: number,
  armedAt: number,
  settle = SESSION_SETTLE_MS,
  maxWait = SESSION_MAX_WAIT_MS,
): number {
  return Math.max(0, Math.min(settle, maxWait - (now - armedAt)));
}

/**
 * Coalesce a burst of live session events into one refresh after the stream
 * goes quiet. A max wait refreshes a continuous stream at a bounded interval.
 *
 * This is a debounce, not a throttle: during a burst no refresh runs, so the
 * list does not keep reordering. A throttle would still fire on a schedule and
 * keep the rows moving while work is active.
 */
export function useSettledSessionRefresh(
  liveSeq: number,
  refresh: () => void,
): void {
  const seen = useRef(liveSeq);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const settleTimer = useRef<number | undefined>(undefined);
  const maxTimer = useRef<number | undefined>(undefined);
  const armedAt = useRef(0);
  const skippedWhileHidden = useRef(false);

  useEffect(() => {
    if (liveSeq <= seen.current) return;
    seen.current = liveSeq;

    const now = Date.now();
    if (armedAt.current === 0) armedAt.current = now;

    if (settleTimer.current !== undefined) {
      window.clearTimeout(settleTimer.current);
    }

    const run = () => {
      if (settleTimer.current !== undefined) {
        window.clearTimeout(settleTimer.current);
        settleTimer.current = undefined;
      }
      if (maxTimer.current !== undefined) {
        window.clearTimeout(maxTimer.current);
        maxTimer.current = undefined;
      }
      armedAt.current = 0;
      if (document.visibilityState !== "visible") {
        skippedWhileHidden.current = true;
        return;
      }
      refreshRef.current();
    };

    const delay = nextSettleDelay(now, armedAt.current);
    if (delay <= 0) {
      run();
      return;
    }

    settleTimer.current = window.setTimeout(run, delay);
    if (maxTimer.current === undefined) {
      maxTimer.current = window.setTimeout(
        run,
        Math.max(0, SESSION_MAX_WAIT_MS - (now - armedAt.current)),
      );
    }

    return () => {
      // The max timer belongs to the whole burst; only the settle timer resets
      // on each event.
      if (settleTimer.current !== undefined) {
        window.clearTimeout(settleTimer.current);
        settleTimer.current = undefined;
      }
    };
  }, [liveSeq]);

  useEffect(
    () => () => {
      if (settleTimer.current !== undefined) {
        window.clearTimeout(settleTimer.current);
      }
      if (maxTimer.current !== undefined) {
        window.clearTimeout(maxTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (!skippedWhileHidden.current) return;
      skippedWhileHidden.current = false;
      refreshRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
}
