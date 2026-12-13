import { useMemo, useRef } from "react";

/**
 * A referentially stable copy of a callback map.
 *
 * Each stable entry forwards to whichever implementation is current when it is
 * called, so a memoized child can take the stable copy as a prop and still run
 * the latest closure — with the latest state — without going stale.
 *
 * Only the function names present on the first call are forwarded. Callers pass
 * a fixed literal shape, so that is a contract, not a limitation.
 */
export function stableHandlers<T extends object>(
  keys: readonly (keyof T)[],
  read: () => T,
): T {
  const stable: Record<string, unknown> = {};
  for (const key of keys) {
    if (typeof key !== "string") continue;
    stable[key] = (...args: unknown[]) => {
      const handler = read()[key as keyof T] as unknown as (
        ...forwarded: unknown[]
      ) => unknown;
      return handler(...args);
    };
  }
  return stable as T;
}

/**
 * `stableHandlers` bound to the latest render, for passing action maps to
 * memoized children.
 */
export function useStableHandlers<T extends object>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  return useMemo(
    () =>
      stableHandlers(Object.keys(handlers) as (keyof T)[], () => latest.current),
    // The shape is fixed for the lifetime of the component.
    [],
  );
}
