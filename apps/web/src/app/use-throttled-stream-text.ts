import { useEffect, useRef, useState } from "react";

export const STREAMING_PARSE_MS = 300;

/**
 * Parse Markdown from a value that lags a fast stream by at most one interval.
 * Plain text is not used because a turn can stay open after its text is
 * complete (a pending question or a running tool), which left the whole answer
 * unrendered.
 */
export function useThrottledStreamText(value: string, active: boolean): string {
  const [display, setDisplay] = useState(value);
  const lastParse = useRef(0);

  useEffect(() => {
    if (!active) {
      setDisplay(value);
      return;
    }
    const elapsed = Date.now() - lastParse.current;
    if (elapsed >= STREAMING_PARSE_MS) {
      lastParse.current = Date.now();
      setDisplay(value);
      return;
    }
    const timer = window.setTimeout(() => {
      lastParse.current = Date.now();
      setDisplay(value);
    }, STREAMING_PARSE_MS - elapsed);
    return () => window.clearTimeout(timer);
  }, [active, value]);

  return active ? display : value;
}
