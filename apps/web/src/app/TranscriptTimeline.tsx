import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  BranchPoint,
  Handoff,
  Message,
  ModelOption,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import type { ResourceContext } from "./urls";
import { useHistoryLocation, useNavigationType } from "./history";
import {
  readScroll,
  readScrollAnchor,
  registerScrollReader,
  writeScrollAnchor,
} from "./scroll-store";
import {
  activityStepsFor,
  ActivityTiles,
  CompactionRow,
  DateSeparator,
  HandoffMessage,
  ShellRow,
  SyntheticRow,
  TranscriptMessage,
  type HandoffAutoStatus,
  type TranscriptItem,
} from "./TranscriptViews";
import {
  buildTranscriptSegments,
  centerRowScrollTop,
  transcriptAnchor,
  transcriptItemKey,
  transcriptMessageIndex,
  transcriptOffsets,
  visibleTranscriptRange,
  anchorScrollTop,
  TRANSCRIPT_OVERSCAN_PX,
  type TranscriptAnchor,
  type TranscriptRange,
} from "./transcript-window";

/**
 * Callbacks the timeline forwards, bundled so the memoized list takes one
 * stable prop instead of a dozen recreated closures.
 */
export type TranscriptActions = {
  switchBranch(point: BranchPoint, siblingId: string): void;
  retry(messageId: string): void | Promise<void>;
  retryModelChange(model: string): void;
  continueTurn(messageId: string): void;
  retryOptimistic(message: Message): void;
  discardOptimistic(message: Message): void;
  edit(message: Message): void;
  editTextChange(value: string): void;
  saveEdit(): void;
  cancelEdit(): void;
  previewFile(path: string): void;
  openSession(ref: string): void;
  stepOpenChange(ownerID: string, open: boolean): void;
  handoffAuto(handoff: Handoff, value: boolean): void;
  openHandoffSettings(): void;
};

export interface TranscriptTimelineProps {
  items: TranscriptItem[];
  messageID?: string;
  client: HubClient;
  sessionRef: string;
  sessionTitle: string;
  providerID?: string;
  directory?: string;
  resource: ResourceContext;
  branches: BranchPoint[];
  branchBusy?: string;
  canRetry: boolean;
  retryBusy?: string;
  retryModels?: ModelOption[];
  retryModelValue?: string;
  retryModelLabel?: string;
  retryModelBusy?: boolean;
  retryModelError?: string;
  canContinue: boolean;
  continueBusy?: string;
  canEdit: boolean;
  editMode?: "branch" | "fork";
  editingMessageID?: string;
  editText: string;
  editBusy: boolean;
  editError?: string;
  editDraftStatus?: string;
  suppressError: boolean;
  subagentStatus?: Record<string, Session["status"] | "unknown">;
  speechEnabled: boolean;
  handoffBusy?: string;
  handoffAutoStatus: HandoffAutoStatus;
  /** Expand and highlight a step when the artifacts panel jumps to it. */
  artifactFocus?: { messageId: string; partId: string; token: number };
  /** The scrolling transcript panel. Kept by SessionDetail for its own scroll state. */
  scrollerRef: RefObject<HTMLElement | null>;
  /** True while the reader is following the bottom of the transcript. */
  followBottom: boolean;
  /** Called once a saved scroll position has been applied (or superseded). */
  onScrollRestored?: () => void;
  actions: TranscriptActions;
}

type TranscriptTraceWindow = Window & {
  __OKTOSO_TRACE_TRANSCRIPT_RENDERS__?: boolean;
  __OKTOSO_TRANSCRIPT_RENDERS__?: number;
};

function traceTranscriptRender(): void {
  if (typeof window === "undefined") return;
  const traced = window as TranscriptTraceWindow;
  if (!traced.__OKTOSO_TRACE_TRANSCRIPT_RENDERS__) return;
  traced.__OKTOSO_TRANSCRIPT_RENDERS__ =
    (traced.__OKTOSO_TRANSCRIPT_RENDERS__ ?? 0) + 1;
}

function retryPromptFor(
  items: TranscriptItem[],
  index: number,
): Message | undefined {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const item = items[cursor];
    if (item?.kind !== "message") continue;
    if (item.message.role === "user") return item.message;
  }
  return undefined;
}

function renderTranscriptItem(
  item: TranscriptItem,
  props: TranscriptTimelineProps,
  onStepOpenChange: (ownerID: string, open: boolean) => void,
  index: number,
): ReactNode {
  const { actions } = props;
  switch (item.kind) {
    case "date":
      return <DateSeparator at={item.at} />;
    case "message":
      return (
        <TranscriptMessage
          message={item.message}
          focused={item.message.id === props.messageID}
          client={props.client}
          sessionRef={props.sessionRef}
          sessionTitle={props.sessionTitle}
          resource={props.resource}
          branchPoint={props.branches.find(
            (point) => point.messageId === item.message.id,
          )}
          branchBusy={props.branchBusy === item.message.id}
          onSwitchBranch={actions.switchBranch}
          canRetry={props.canRetry}
          retryBusy={props.retryBusy === item.message.id}
          onRetry={actions.retry}
          retryPrompt={retryPromptFor(props.items, index)}
          retryModels={props.retryModels}
          retryModelValue={props.retryModelValue}
          retryModelLabel={props.retryModelLabel}
          retryModelBusy={props.retryModelBusy}
          retryModelError={props.retryModelError}
          onRetryModelChange={actions.retryModelChange}
          canContinue={props.canContinue}
          continueBusy={props.continueBusy === item.message.id}
          onContinue={actions.continueTurn}
          onRetryOptimistic={actions.retryOptimistic}
          onDiscardOptimistic={actions.discardOptimistic}
          canEdit={props.canEdit}
          editMode={props.editMode}
          onEdit={actions.edit}
          editing={props.editingMessageID === item.message.id}
          editText={
            props.editingMessageID === item.message.id ? props.editText : ""
          }
          editBusy={props.editBusy}
          editError={props.editError}
          editDraftStatus={props.editDraftStatus}
          onEditTextChange={actions.editTextChange}
          onSaveEdit={actions.saveEdit}
          onCancelEdit={actions.cancelEdit}
          suppressError={props.suppressError}
          onPreviewFile={actions.previewFile}
          onOpenSession={actions.openSession}
          onStepOpenChange={onStepOpenChange}
          subagentStatus={props.subagentStatus}
          speechEnabled={props.speechEnabled}
          {...(props.artifactFocus?.messageId === item.message.id
            ? {
                focusPartId: props.artifactFocus.partId,
                focusToken: props.artifactFocus.token,
              }
            : {})}
        />
      );
    case "compaction":
      return (
        <div
          id={`message-${item.message.id}`}
          data-message-ids={item.message.id}
          className={
            item.message.id === props.messageID
              ? "chat-focus-target"
              : undefined
          }
        >
          <CompactionRow
            message={item.message}
            client={props.client}
            resource={props.resource}
          />
        </div>
      );
    case "shell":
      return (
        <div
          id={`message-${item.message.id}`}
          data-message-ids={item.message.id}
          className={
            item.message.id === props.messageID
              ? "chat-focus-target"
              : undefined
          }
        >
          <ShellRow
            message={item.message}
            client={props.client}
            providerID={props.providerID}
            sessionRef={props.sessionRef}
            directory={props.directory}
          />
        </div>
      );
    case "synthetic":
      return (
        <div
          id={`message-${item.message.id}`}
          data-message-ids={item.message.id}
          className={
            item.message.id === props.messageID
              ? "chat-focus-target"
              : undefined
          }
        >
          <SyntheticRow
            message={item.message}
            client={props.client}
            resource={props.resource}
          />
        </div>
      );
    case "handoff":
      return (
        <HandoffMessage
          handoff={item.handoff}
          autoBusy={props.handoffBusy === item.handoff.id}
          autoStatus={props.handoffAutoStatus}
          onAutoChange={(value) => actions.handoffAuto(item.handoff, value)}
          onOpenAutoSettings={actions.openHandoffSettings}
        />
      );
    case "activity":
      return (
        <div
          id={`message-${item.messages[0]?.id}`}
          data-message-ids={item.messages.map((message) => message.id).join(" ")}
          className={
            item.messages.some((message) => message.id === props.messageID)
              ? "chat-focus-target"
              : undefined
          }
        >
          <ActivityTiles
            steps={activityStepsFor(item)}
            client={props.client}
            resource={props.resource}
            onPreviewFile={actions.previewFile}
            onOpenSession={actions.openSession}
            onStepOpenChange={onStepOpenChange}
            subagentStatus={props.subagentStatus}
            streaming={item.messages.at(-1)?.streaming === true}
            {...(props.artifactFocus &&
            item.messages.some(
              (message) => message.id === props.artifactFocus!.messageId,
            )
              ? {
                  focusPartId: props.artifactFocus.partId,
                  focusToken: props.artifactFocus.token,
                }
              : {})}
            header={{
              label: "Agent activity",
              at: item.messages[0]?.createdAt ?? 0,
              endAt:
                item.messages.at(-1)?.completedAt ??
                item.messages.at(-1)?.createdAt,
            }}
          />
        </div>
      );
  }
}

function readListTop(panel: HTMLElement, timeline: HTMLElement): number {
  const top =
    timeline.getBoundingClientRect().top -
    panel.getBoundingClientRect().top +
    panel.scrollTop;
  return Math.max(0, top);
}

/**
 * The windowed transcript rows.
 *
 * Only rows near the viewport (plus focus, editor, and navigation targets)
 * mount. Height is measured per row after mount and cached; spacers hold the
 * scroll height of unmounted gaps. Prepends and measurement changes preserve a
 * keyed anchor; streaming follows the bottom only while the reader was already
 * following it.
 */
export const TranscriptTimeline = memo(function TranscriptTimeline(
  props: TranscriptTimelineProps,
) {
  traceTranscriptRender();
  const { actions } = props;
  const history = useHistoryLocation();
  const navigationType = useNavigationType();
  const entryKeyRef = useRef(history.key);
  entryKeyRef.current = history.key;
  const initialSavedRef = useRef<
    { anchor?: TranscriptAnchor; pixel?: number } | null | undefined
  >(undefined);
  if (initialSavedRef.current === undefined) {
    const savedAnchor = readScrollAnchor(history.key, "transcript");
    const savedPixel = readScroll(history.key, "transcript");
    initialSavedRef.current =
      savedAnchor || savedPixel !== undefined
        ? {
            ...(savedAnchor
              ? { anchor: { key: savedAnchor.key, delta: savedAnchor.delta } }
              : {}),
            ...(savedPixel !== undefined ? { pixel: savedPixel } : {}),
          }
        : null;
  }
  const scrollerRef = props.scrollerRef;
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const heights = heightsRef.current;
  const [heightVersion, setHeightVersion] = useState(0);
  const [, setRangeVersion] = useState(0);
  const [, setNavigationVersion] = useState(0);
  const [, setRestoreVersion] = useState(0);
  const [focusedKey, setFocusedKey] = useState<string | undefined>();
  const [openStepRows, setOpenStepRows] = useState<Set<string>>(
    () => new Set(),
  );

  const keys = useMemo(() => props.items.map(transcriptItemKey), [props.items]);
  const messageIndex = useMemo(
    () => transcriptMessageIndex(props.items),
    [props.items],
  );
  const offsets = useMemo(
    () => transcriptOffsets(props.items, keys, heights),
    // `heightVersion` invalidates the cached map after measurements.
    [props.items, keys, heights, heightVersion],
  );
  const totalHeight = offsets[offsets.length - 1] ?? 0;

  const viewportHeightRef = useRef(800);
  const scrollTopRef = useRef(0);
  const listTopRef = useRef(0);
  const anchorRef = useRef<TranscriptAnchor | undefined>(undefined);
  const anchorEntriesRef = useRef<Map<string, TranscriptAnchor>>(new Map());
  const activeEntryRef = useRef<string | undefined>(undefined);
  const actionsRef = useRef(props.actions);
  actionsRef.current = props.actions;
  const lastRangeRef = useRef<TranscriptRange>({ start: 0, end: 0 });
  const listWidthRef = useRef<number | undefined>(undefined);
  const rowObserverRef = useRef<ResizeObserver | null>(null);
  const observedRowsRef = useRef<Set<Element>>(new Set());
  const followBottomRef = useRef(props.followBottom);
  followBottomRef.current = props.followBottom;
  const itemsRef = useRef(props.items);
  itemsRef.current = props.items;
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;
  const totalRef = useRef(totalHeight);
  totalRef.current = totalHeight;
  const previousItemsRef = useRef<TranscriptItem[] | undefined>(undefined);
  const handledNavigationRef = useRef<string | undefined>(undefined);
  const pendingRestoreRef = useRef<
    | {
        entryKey: string;
        anchor?: TranscriptAnchor;
        pixel?: number;
      }
    | undefined
  >(undefined);
  const stepOwnersRef = useRef<Map<string, string>>(new Map());
  const stepCallbacksRef = useRef<
    Map<string, (ownerID: string, open: boolean) => void>
  >(new Map());
  const mountedRef = useRef(true);
  const pinPendingRef = useRef(false);
  const localFollowRef = useRef(
    props.followBottom && initialSavedRef.current === null,
  );
  const previousScrollTopRef = useRef(0);
  const programmaticScrollRef = useRef(false);
  const syncRangeRef = useRef<() => void>(() => undefined);

  const markRestored = () => {
    props.onScrollRestored?.();
  };

  const rememberAnchor = (anchor: TranscriptAnchor | undefined) => {
    if (!anchor) return;
    anchorRef.current = anchor;
    anchorEntriesRef.current.set(entryKeyRef.current, anchor);
  };

  const artifactTarget = props.artifactFocus
    ? {
        token: `artifact:${props.artifactFocus.token}`,
        messageId: props.artifactFocus.messageId,
      }
    : undefined;
  const messageTarget = props.messageID
    ? { token: `message:${props.messageID}`, messageId: props.messageID }
    : undefined;
  const activeTarget = artifactTarget ?? messageTarget;
  const targetIndex = activeTarget
    ? messageIndex.get(activeTarget.messageId)
    : undefined;
  const targetKey = targetIndex !== undefined ? keys[targetIndex] : undefined;
  const targetPending = Boolean(
    activeTarget &&
      targetKey &&
      handledNavigationRef.current !== activeTarget.token,
  );
  const editingIndex = props.editingMessageID
    ? messageIndex.get(props.editingMessageID)
    : undefined;
  const editingKey = editingIndex !== undefined ? keys[editingIndex] : undefined;
  const pendingRestore = pendingRestoreRef.current;
  const restoreKey =
    pendingRestore &&
    pendingRestore.entryKey === history.key &&
    pendingRestore.anchor &&
    keys.includes(pendingRestore.anchor.key)
      ? pendingRestore.anchor.key
      : undefined;
  const pinnedKeys = useMemo(() => {
    const pinned = new Set<string>();
    if (focusedKey) pinned.add(focusedKey);
    if (editingKey) pinned.add(editingKey);
    if (targetPending && targetKey) pinned.add(targetKey);
    if (restoreKey) pinned.add(restoreKey);
    for (const key of openStepRows) pinned.add(key);
    return pinned;
  }, [
    focusedKey,
    editingKey,
    targetPending,
    targetKey,
    restoreKey,
    openStepRows,
  ]);

  const viewportHeight = viewportHeightRef.current;
  const followActive = props.followBottom && localFollowRef.current;
  const effectiveScroll = followActive
    ? Math.max(0, totalHeight - viewportHeight)
    : scrollTopRef.current - listTopRef.current;
  const renderRange = visibleTranscriptRange(
    offsets,
    effectiveScroll,
    viewportHeight,
    TRANSCRIPT_OVERSCAN_PX,
  );
  const segments = useMemo(
    () =>
      buildTranscriptSegments(
        keys,
        offsets,
        renderRange,
        pinnedKeys,
      ),
    [keys, offsets, renderRange.start, renderRange.end, pinnedKeys],
  );

  useEffect(() => {
    if (!activeTarget) handledNavigationRef.current = undefined;
  }, [activeTarget]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const key = history.key;
    if (navigationType === "push") {
      activeEntryRef.current = key;
      pendingRestoreRef.current = undefined;
      return;
    }
    if (navigationType === "replace" && activeEntryRef.current === key) {
      return;
    }
    activeEntryRef.current = key;
    const anchor = readScrollAnchor(key, "transcript");
    const pixel = readScroll(key, "transcript");
    if (!anchor && pixel === undefined) {
      pendingRestoreRef.current = undefined;
      return;
    }
    pendingRestoreRef.current = {
      entryKey: key,
      ...(anchor
        ? { anchor: { key: anchor.key, delta: anchor.delta } }
        : {}),
      ...(pixel !== undefined ? { pixel } : {}),
    };
    setRestoreVersion((value) => value + 1);
  }, [history.key, navigationType]);

  useEffect(() => {
    const key = history.key;
    const save = () => {
      let anchor = anchorEntriesRef.current.get(key);
      if (key === entryKeyRef.current && offsetsRef.current.length > 1) {
        const panel = scrollerRef.current;
        const live = panel
          ? transcriptAnchor(
              offsetsRef.current,
              keysRef.current,
              panel.scrollTop - listTopRef.current,
            )
          : anchorRef.current;
        if (live) {
          anchor = live;
          anchorRef.current = live;
          anchorEntriesRef.current.set(key, live);
        }
      }
      if (anchor) writeScrollAnchor(key, "transcript", anchor);
    };
    const unregister = registerScrollReader(save);
    return () => {
      save();
      unregister();
    };
  }, [history.key, scrollerRef]);

  useEffect(() => {
    stepCallbacksRef.current.clear();
    stepOwnersRef.current.clear();
    setOpenStepRows(new Set());
  }, [props.sessionRef]);

  const stepCallbackFor = (rowKey: string) => {
    let callback = stepCallbacksRef.current.get(rowKey);
    if (!callback) {
      callback = (ownerID, open) => {
        actionsRef.current.stepOpenChange(ownerID, open);
        const owners = stepOwnersRef.current;
        if (open) owners.set(ownerID, rowKey);
        else owners.delete(ownerID);
        if (!mountedRef.current) return;
        const hasOpen = Array.from(owners.values()).includes(rowKey);
        setOpenStepRows((current) => {
          if (hasOpen === current.has(rowKey)) return current;
          const next = new Set(current);
          if (hasOpen) next.add(rowKey);
          else next.delete(rowKey);
          return next;
        });
      };
      stepCallbacksRef.current.set(rowKey, callback);
    }
    return callback;
  };

  useEffect(() => {
    localFollowRef.current = props.followBottom;
  }, [props.followBottom]);

  useEffect(() => {
    const present = new Set(keys);
    for (const key of heights.keys()) {
      if (!present.has(key)) heights.delete(key);
    }
  }, [keys, heights]);

  useEffect(() => {
    const panel = scrollerRef.current;
    if (!panel) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      const key = entryKeyRef.current;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (key !== entryKeyRef.current) return;
        const timeline = timelineRef.current;
        if (!timeline) return;
        listTopRef.current = readListTop(panel, timeline);
        const programmatic = programmaticScrollRef.current;
        programmaticScrollRef.current = false;
        if (!programmatic && panel.scrollTop < previousScrollTopRef.current - 1) {
          localFollowRef.current = false;
        }
        previousScrollTopRef.current = panel.scrollTop;
        scrollTopRef.current = panel.scrollTop;
        viewportHeightRef.current = panel.clientHeight;
        const offsetsNow = offsetsRef.current;
        const keysNow = keysRef.current;
        if (!programmatic && offsetsNow.length > 1) {
          const nextAnchor = transcriptAnchor(
            offsetsNow,
            keysNow,
            panel.scrollTop - listTopRef.current,
          );
          if (nextAnchor) {
            anchorRef.current = nextAnchor;
            anchorEntriesRef.current.set(key, nextAnchor);
          }
        }
        if (anchorRef.current) {
          writeScrollAnchor(key, "transcript", anchorRef.current);
        }
        syncRangeRef.current();
      });
    };
    panel.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      panel.removeEventListener("scroll", onScroll);
    };
  }, [scrollerRef]);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const panel = scrollerRef.current;
    if (!panel) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      const width = entry ? entry.contentRect.width : panel.clientWidth;
      const previous = listWidthRef.current;
      listWidthRef.current = width;
      viewportHeightRef.current = panel.clientHeight;
      if (previous !== undefined && Math.abs(width - previous) > 1) {
        heightsRef.current.clear();
        setHeightVersion((value) => value + 1);
      }
      syncRangeRef.current();
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [scrollerRef]);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || !scrollerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const panel = scrollerRef.current;
      if (!panel) return;
      let changed = false;
      for (const entry of entries) {
        const node = entry.target as HTMLElement;
        const key = node.dataset.transcriptKey;
        if (!key) continue;
        const measured =
          entry.borderBoxSize?.[0]?.blockSize ??
          node.getBoundingClientRect().height;
        const previous = heightsRef.current.get(key);
        if (
          previous === undefined ||
          Math.abs(previous - measured) > 0.5
        ) {
          heightsRef.current.set(key, measured);
          changed = true;
        }
      }
      if (!changed) return;
      const itemsNow = itemsRef.current;
      const keysNow = keysRef.current;
      const newOffsets = transcriptOffsets(
        itemsNow,
        keysNow,
        heightsRef.current,
      );
      offsetsRef.current = newOffsets;
      totalRef.current = newOffsets[newOffsets.length - 1] ?? 0;
      viewportHeightRef.current = panel.clientHeight;
      const timeline = timelineRef.current;
      if (timeline) listTopRef.current = readListTop(panel, timeline);
      const listTop = listTopRef.current;
      if (followBottomRef.current && localFollowRef.current) {
        if (Math.abs(panel.scrollTop - panel.scrollHeight) > 0.5) {
          programmaticScrollRef.current = true;
        }
        panel.scrollTop = panel.scrollHeight;
        scrollTopRef.current = panel.scrollTop;
        previousScrollTopRef.current = panel.scrollTop;
      } else {
        const anchor = anchorRef.current;
        const relative = anchor
          ? anchorScrollTop(newOffsets, keysNow, anchor)
          : undefined;
        if (relative !== undefined) {
          const max = Math.max(0, panel.scrollHeight - panel.clientHeight);
          const desired = Math.max(0, Math.min(max, listTop + relative));
          if (Math.abs(panel.scrollTop - desired) > 0.5) {
            programmaticScrollRef.current = true;
            panel.scrollTop = desired;
            scrollTopRef.current = panel.scrollTop;
            previousScrollTopRef.current = panel.scrollTop;
          }
        }
      }
      setHeightVersion((value) => value + 1);
      syncRangeRef.current();
    });
    rowObserverRef.current = observer;
    return () => {
      observer.disconnect();
      rowObserverRef.current = null;
      observedRowsRef.current = new Set();
    };
  }, [scrollerRef]);

  useEffect(() => {
    const panel = scrollerRef.current;
    if (!panel) return;
    let frame = 0;
    const keyFrom = (target: EventTarget | null): string | undefined => {
      if (!(target instanceof Element)) return undefined;
      const row = target.closest<HTMLElement>("[data-transcript-key]");
      return row && panel.contains(row)
        ? row.dataset.transcriptKey
        : undefined;
    };
    const setKey = (next: string | undefined) => {
      setFocusedKey((current) => (current === next ? current : next));
    };
    const onFocusIn = (event: FocusEvent) => setKey(keyFrom(event.target));
    const onFocusOut = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        setKey(keyFrom(document.activeElement));
      });
    };
    panel.addEventListener("focusin", onFocusIn);
    panel.addEventListener("focusout", onFocusOut);
    setKey(keyFrom(document.activeElement));
    return () => {
      if (frame) cancelAnimationFrame(frame);
      panel.removeEventListener("focusin", onFocusIn);
      panel.removeEventListener("focusout", onFocusOut);
    };
  }, [scrollerRef]);

  syncRangeRef.current = () => {
    const panel = scrollerRef.current;
    if (!panel) return;
    const offsetsNow = offsetsRef.current;
    if (offsetsNow.length <= 1) return;
    const viewport = panel.clientHeight;
    viewportHeightRef.current = viewport;
    const effective =
      followBottomRef.current && localFollowRef.current
        ? Math.max(0, totalRef.current - viewport)
        : panel.scrollTop - listTopRef.current;
    const next = visibleTranscriptRange(
      offsetsNow,
      effective,
      viewport,
      TRANSCRIPT_OVERSCAN_PX,
    );
    const previous = lastRangeRef.current;
    if (next.start !== previous.start || next.end !== previous.end) {
      lastRangeRef.current = next;
      setRangeVersion((value) => value + 1);
    }
  };

  useLayoutEffect(() => {
    const panel = scrollerRef.current;
    const timeline = timelineRef.current;
    if (!panel || !timeline) return;
    const listTop = readListTop(panel, timeline);
    listTopRef.current = listTop;
    const viewport = panel.clientHeight || viewportHeightRef.current;
    viewportHeightRef.current = viewport;
    const rowNodes = Array.from(
      timeline.querySelectorAll<HTMLElement>(".chat-row[data-transcript-key]"),
    );

    let heightsChanged = false;
    for (const node of rowNodes) {
      const key = node.dataset.transcriptKey;
      if (!key) continue;
      const measured = node.getBoundingClientRect().height;
      const previous = heights.get(key);
      if (previous === undefined || Math.abs(previous - measured) > 0.5) {
        heights.set(key, measured);
        heightsChanged = true;
      }
    }
    const effectiveOffsets = heightsChanged
      ? transcriptOffsets(props.items, keys, heights)
      : offsets;
    const effectiveTotal =
      effectiveOffsets[effectiveOffsets.length - 1] ?? 0;
    offsetsRef.current = effectiveOffsets;
    totalRef.current = effectiveTotal;

    const itemsChanged = previousItemsRef.current !== props.items;
    let handledNavigation = false;
    if (
      activeTarget &&
      handledNavigationRef.current !== activeTarget.token
    ) {
      const index = messageIndex.get(activeTarget.messageId);
      if (index !== undefined) {
        const relative = centerRowScrollTop(
          effectiveOffsets,
          index,
          viewport,
        );
        if (relative !== undefined) {
          const max = Math.max(0, panel.scrollHeight - viewport);
          const desired = Math.max(0, Math.min(max, listTop + relative));
          if (Math.abs(panel.scrollTop - desired) > 0.5) {
            programmaticScrollRef.current = true;
          }
          panel.scrollTop = desired;
          scrollTopRef.current = panel.scrollTop;
          rememberAnchor({
            key: keys[index]!,
            delta: panel.scrollTop - listTop - effectiveOffsets[index]!,
          });
          handledNavigationRef.current = activeTarget.token;
          handledNavigation = true;
          localFollowRef.current =
            panel.scrollHeight - panel.scrollTop - viewport < 80;
          pinPendingRef.current = false;
          previousScrollTopRef.current = panel.scrollTop;
        }
      }
    }

    let handledRestore = false;
    const restore = pendingRestoreRef.current;
    if (handledNavigation) {
      if (restore) {
        pendingRestoreRef.current = undefined;
        setRestoreVersion((value) => value + 1);
        markRestored();
      }
    } else if (
      restore &&
      restore.entryKey === history.key &&
      props.items.length > 0
    ) {
      const anchor = restore.anchor;
      const index = anchor ? keys.indexOf(anchor.key) : -1;
      if (anchor && index >= 0) {
        const relative = effectiveOffsets[index]! + anchor.delta;
        const max = Math.max(0, panel.scrollHeight - viewport);
        const desired = Math.max(0, Math.min(max, listTop + relative));
        if (Math.abs(panel.scrollTop - desired) > 0.5) {
          programmaticScrollRef.current = true;
          panel.scrollTop = desired;
        }
        scrollTopRef.current = panel.scrollTop;
        previousScrollTopRef.current = panel.scrollTop;
        rememberAnchor(anchor);
        pendingRestoreRef.current = undefined;
        handledRestore = true;
        localFollowRef.current = false;
        setRestoreVersion((value) => value + 1);
        markRestored();
      } else if (restore.pixel !== undefined) {
        const max = Math.max(0, panel.scrollHeight - viewport);
        const desired = Math.max(0, Math.min(max, restore.pixel));
        if (Math.abs(panel.scrollTop - desired) > 0.5) {
          programmaticScrollRef.current = true;
          panel.scrollTop = desired;
        }
        scrollTopRef.current = panel.scrollTop;
        previousScrollTopRef.current = panel.scrollTop;
        const restored = transcriptAnchor(
          effectiveOffsets,
          keys,
          panel.scrollTop - listTop,
        );
        if (restored) rememberAnchor(restored);
        pendingRestoreRef.current = undefined;
        handledRestore = true;
        localFollowRef.current = false;
        setRestoreVersion((value) => value + 1);
        markRestored();
      } else {
        pendingRestoreRef.current = undefined;
        setRestoreVersion((value) => value + 1);
        markRestored();
      }
    }

    if (handledNavigation || handledRestore) {
      pinPendingRef.current = false;
    } else if (props.followBottom && localFollowRef.current) {
      if (heightsChanged || itemsChanged) {
        pinPendingRef.current = true;
      }
      if (!heightsChanged && pinPendingRef.current) {
        if (Math.abs(panel.scrollTop - panel.scrollHeight) > 0.5) {
          programmaticScrollRef.current = true;
        }
        panel.scrollTop = panel.scrollHeight;
        scrollTopRef.current = panel.scrollTop;
        previousScrollTopRef.current = panel.scrollTop;
        rememberAnchor(
          transcriptAnchor(
            effectiveOffsets,
            keys,
            panel.scrollTop - listTop,
          ),
        );
        pinPendingRef.current = false;
      }
    } else if (heightsChanged || itemsChanged) {
      pinPendingRef.current = false;
      const anchor = anchorRef.current;
      const relative = anchor
        ? anchorScrollTop(effectiveOffsets, keys, anchor)
        : undefined;
      if (relative !== undefined) {
        const max = Math.max(0, panel.scrollHeight - viewport);
        const desired = Math.max(0, Math.min(max, listTop + relative));
        if (Math.abs(panel.scrollTop - desired) > 0.5) {
          programmaticScrollRef.current = true;
          panel.scrollTop = desired;
          scrollTopRef.current = panel.scrollTop;
          previousScrollTopRef.current = panel.scrollTop;
        }
        // Keep the same keyed anchor through subsequent measurement passes;
        // re-deriving from the new scrollTop would pick an estimated row and
        // drift as that row's height is corrected.
        if (anchor) {
          anchorRef.current = anchor;
          anchorEntriesRef.current.set(entryKeyRef.current, anchor);
        }
      }
    }

    if (heightsChanged) setHeightVersion((value) => value + 1);
    if (handledNavigation) setNavigationVersion((value) => value + 1);

    const observer = rowObserverRef.current;
    if (observer) {
      const current = new Set<Element>(rowNodes);
      for (const previous of observedRowsRef.current) {
        if (!current.has(previous)) observer.unobserve(previous);
      }
      for (const node of current) {
        if (!observedRowsRef.current.has(node)) observer.observe(node);
      }
      observedRowsRef.current = current;
    }

    previousItemsRef.current = props.items;
    const nextRange = visibleTranscriptRange(
      effectiveOffsets,
      props.followBottom && localFollowRef.current
        ? Math.max(0, effectiveTotal - viewport)
        : scrollTopRef.current - listTop,
      viewport,
      TRANSCRIPT_OVERSCAN_PX,
    );
    lastRangeRef.current = nextRange;
    if (
      nextRange.start !== renderRange.start ||
      nextRange.end !== renderRange.end
    ) {
      setRangeVersion((value) => value + 1);
    }
  });

  if (props.items.length === 0) return null;

  return (
    <div className="chat-timeline" ref={timelineRef}>
      {segments.map((segment) => {
        if (segment.kind === "spacer") {
          return (
            <div
              className="chat-timeline-spacer"
              key={segment.key}
              style={{ height: `${segment.height}px` }}
              aria-hidden="true"
            />
          );
        }
        const item = props.items[segment.index]!;
        const afterDate =
          segment.index > 0 &&
          props.items[segment.index - 1]?.kind === "date";
        return (
          <div
            className="chat-row"
            key={segment.key}
            data-transcript-key={segment.key}
            data-item-kind={item.kind}
            {...(afterDate ? { "data-after-date": "true" } : {})}
          >
            {renderTranscriptItem(
              item,
              props,
              stepCallbackFor(segment.key),
              segment.index,
            )}
          </div>
        );
      })}
    </div>
  );
});
