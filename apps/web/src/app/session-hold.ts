import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  cloneFolderGroups,
  countGroupSessions,
  holdContent,
  holdPending,
  mergeHeldGroups,
  type HeldSessionContent,
  type SessionFolderTreeGroup,
} from "./session-context";

/** Wait this long after the pointer or focus leaves before releasing. */
export const SESSION_HOLD_RELEASE_MS = 250;

const EMPTY_HOLD = { pending: 0, attention: 0 };

export interface SessionHoldOptions {
  /** The live folder groups in the current scope. */
  liveGroups: SessionFolderTreeGroup[];
  /** Every live session by ref, so held rows refresh their content in place. */
  liveByRef: Map<string, Session>;
  /** Count shown when no hold is active; defaults to the group session count. */
  liveCount?: number;
  /** False for flat audit lists that do not hold order. */
  enabled?: boolean;
  /** Stay held while true, for a scrolled list; releases when false. */
  pinned?: boolean;
  /**
   * Change to re-snapshot the live order on a manual action (filter, scope,
   * refresh). Live updates must leave this key alone.
   */
  resnapshotKey?: string | number;
}

export interface SessionHoldProps {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus: (event: ReactFocusEvent<HTMLElement>) => void;
  onBlur: (event: ReactFocusEvent<HTMLElement>) => void;
}

/**
 * Hold a session list's folder order, row order, and preview membership while
 * the pointer or keyboard focus is inside the list, or while a scrolled list
 * is pinned. Status, attention, unread, titles, and relative times still
 * update in place from the live session map.
 */
export function useSessionHold(options: SessionHoldOptions) {
  const {
    liveGroups,
    liveByRef,
    liveCount,
    enabled = true,
    pinned = false,
    resnapshotKey,
  } = options;

  const liveGroupsRef = useRef(liveGroups);
  const enabledRef = useRef(enabled);
  const pinnedRef = useRef(pinned);
  liveGroupsRef.current = liveGroups;
  enabledRef.current = enabled;
  pinnedRef.current = pinned;

  const heldRef = useRef(false);
  const heldContentRef = useRef<Map<string, HeldSessionContent>>(new Map());
  const pointerHeld = useRef(false);
  const focusHeld = useRef(false);
  const releaseTimer = useRef<number | undefined>(undefined);
  const [heldGroups, setHeldGroups] =
    useState<SessionFolderTreeGroup[] | null>(null);

  const startHold = useCallback(() => {
    if (!enabledRef.current || heldRef.current) return;
    const snapshot = cloneFolderGroups(liveGroupsRef.current);
    if (countGroupSessions(snapshot) === 0) return;
    heldRef.current = true;
    heldContentRef.current = holdContent(snapshot);
    setHeldGroups(snapshot);
  }, []);

  const releaseHold = useCallback(() => {
    if (!heldRef.current) return;
    heldRef.current = false;
    heldContentRef.current = new Map();
    setHeldGroups(null);
  }, []);

  const applyHold = useCallback(() => {
    if (!heldRef.current) return;
    const snapshot = cloneFolderGroups(liveGroupsRef.current);
    if (countGroupSessions(snapshot) === 0) {
      releaseHold();
      return;
    }
    heldContentRef.current = holdContent(snapshot);
    setHeldGroups(snapshot);
  }, [releaseHold]);

  const scheduleRelease = useCallback(() => {
    window.clearTimeout(releaseTimer.current);
    releaseTimer.current = window.setTimeout(() => {
      if (!pointerHeld.current && !focusHeld.current && !pinnedRef.current) {
        releaseHold();
      }
    }, SESSION_HOLD_RELEASE_MS);
  }, [releaseHold]);

  useEffect(
    () => () => {
      window.clearTimeout(releaseTimer.current);
    },
    [],
  );

  // Manual filter, scope, or refresh changes re-snapshot the live order
  // instead of holding the old result. Pinned and enabled changes start or
  // stop the hold without waiting for a new pointer event.
  useLayoutEffect(() => {
    if (resnapshotKey === undefined) return;
    if (!enabledRef.current) return;
    if (!heldRef.current) {
      if (pointerHeld.current || focusHeld.current || pinnedRef.current) {
        startHold();
      }
      return;
    }
    const snapshot = cloneFolderGroups(liveGroupsRef.current);
    heldContentRef.current = holdContent(snapshot);
    setHeldGroups(snapshot);
  }, [resnapshotKey, startHold]);

  useEffect(() => {
    window.clearTimeout(releaseTimer.current);
    if (!enabled) {
      releaseHold();
      return;
    }
    if (pinned || pointerHeld.current || focusHeld.current) {
      startHold();
    } else {
      releaseHold();
    }
  }, [enabled, pinned, startHold, releaseHold]);

  const onPointerEnter = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch") return;
      pointerHeld.current = true;
      window.clearTimeout(releaseTimer.current);
      startHold();
    },
    [startHold],
  );

  const onPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch") return;
      pointerHeld.current = false;
      scheduleRelease();
    },
    [scheduleRelease],
  );

  const onFocus = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        !target.matches(":focus-visible")
      ) {
        return;
      }
      focusHeld.current = true;
      window.clearTimeout(releaseTimer.current);
      startHold();
    },
    [startHold],
  );

  const onBlur = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
        return;
      }
      focusHeld.current = false;
      scheduleRelease();
    },
    [scheduleRelease],
  );

  const shownGroups = useMemo(
    () =>
      heldGroups ? mergeHeldGroups(heldGroups, liveByRef) : liveGroups,
    [heldGroups, liveByRef, liveGroups],
  );
  const displayGroups = enabled && heldGroups ? shownGroups : liveGroups;
  const displayCount = enabled && heldGroups
    ? countGroupSessions(shownGroups)
    : (liveCount ?? countGroupSessions(liveGroups));
  const holdInfo = useMemo(
    () =>
      enabled && heldGroups
        ? holdPending(liveGroups, shownGroups, heldContentRef.current)
        : EMPTY_HOLD,
    [enabled, heldGroups, liveGroups, shownGroups],
  );
  const holding = enabled && heldGroups !== null;
  const activeHold =
    holding &&
    displayCount > 0 &&
    (holdInfo.pending > 0 || holdInfo.attention > 0);
  const holdNumerator =
    holdInfo.attention > 0 ? holdInfo.attention : holdInfo.pending;
  const holdDetail =
    holdInfo.attention > 0
      ? `${holdInfo.attention} blocking prompt${holdInfo.attention === 1 ? "" : "s"} held while you browse.${holdInfo.pending > 0 ? ` ${holdInfo.pending} update${holdInfo.pending === 1 ? "" : "s"} also waiting.` : ""}`
      : `${holdInfo.pending} update${holdInfo.pending === 1 ? "" : "s"} held while you browse.`;

  const holdProps: SessionHoldProps = {
    onPointerEnter,
    onPointerLeave,
    onFocus,
    onBlur,
  };

  return {
    displayGroups,
    displayCount,
    holdInfo,
    holding,
    activeHold,
    holdNumerator,
    holdDetail,
    applyHold,
    holdProps,
  };
}
