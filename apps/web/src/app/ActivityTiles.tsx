import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import { hasOpenModalDialog } from "./focus";
import { Icon } from "./Icon";
import { useLazyImageSource, useNearViewport } from "./image-loading";
import type { ResourceContext } from "./urls";
import {
  ACTIVITY_ICONS,
  activityStatusLabel,
  flattenActivity,
  type ActivityItem,
} from "./activity-model";

export interface ActivityDetailContext<T> {
  item: ActivityItem<T>;
  /** Position in the flat grid, including grouped children. */
  index: number;
  total: number;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}

export interface ActivityTilesProps<T> {
  items: ActivityItem<T>[];
  /** Toggle row label. */
  label: string;
  /** Pre-formatted, because the chat and dock use different clocks. */
  time?: string;
  /**
   * Reports whether a step panel is open, keyed by this panel's stable owner
   * id. Several panels can be mounted at once, and one closing or unmounting
   * must only release its own ownership.
   */
  onStepOpenChange?: (ownerID: string, open: boolean) => void;
  /** Step part to expand and highlight, e.g. from the session artifacts panel. */
  focusPartId?: string;
  /** Changes on every locate request so the same step can be targeted twice. */
  focusToken?: number;
  /** Image resolution context for chat activity previews. */
  client?: HubClient;
  resource?: ResourceContext;
  renderDetail: (context: ActivityDetailContext<T>) => ReactNode;
}

const EMPTY_RESOURCE: ResourceContext = {};

function ActivityImageDot(props: {
  preview: { url: string; name: string; count: number };
  client?: HubClient;
  resource: ResourceContext;
}) {
  const { nodeRef, near } = useNearViewport();
  const { src, failed: sourceFailed } = useLazyImageSource(
    props.preview.url,
    props.client,
    props.resource,
    near,
  );
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const [brokenSrc, setBrokenSrc] = useState<string>();
  const failed = sourceFailed || (src !== undefined && brokenSrc === src);
  const loaded = src !== undefined && loadedSrc === src;
  return (
    <span
      ref={nodeRef}
      className={`activity-dot is-image${failed ? " is-unavailable" : ""}`}
      data-kind="image"
    >
      {src && !failed ? (
        <img
          className={loaded ? "is-loaded" : undefined}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setLoadedSrc(src)}
          onError={() => setBrokenSrc(src)}
        />
      ) : null}
      {!loaded ? (
        <span className="activity-dot-skeleton" aria-hidden="true">
          {failed ? <Icon name="image" size={8} /> : null}
        </span>
      ) : null}
    </span>
  );
}

function ActivityImageTile(props: {
  item: ActivityItem<unknown>;
  flatId: string;
  open: boolean;
  located: boolean;
  depth: number;
  client?: HubClient;
  resource: ResourceContext;
  onToggle: () => void;
}) {
  const preview = props.item.preview!;
  const { nodeRef, near } = useNearViewport();
  const { src, failed: sourceFailed } = useLazyImageSource(
    preview.url,
    props.client,
    props.resource,
    near,
  );
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const [brokenSrc, setBrokenSrc] = useState<string>();
  const failed = sourceFailed || (src !== undefined && brokenSrc === src);
  const loaded = src !== undefined && loadedSrc === src;
  const { item } = props;
  return (
    <button
      ref={nodeRef}
      className={`activity-tile is-image-step${failed ? " is-unavailable" : ""}`}
      type="button"
      data-kind="image"
      data-icon={ACTIVITY_ICONS[item.kind]}
      data-status={item.status}
      data-open={props.open ? "true" : "false"}
      data-step-id={props.flatId}
      {...(props.located ? { "data-located": "true" } : {})}
      {...(props.depth > 0 ? { "data-depth": props.depth } : {})}
      aria-expanded={props.open}
      aria-label={[
        item.label,
        preview.name,
        preview.count > 1 ? `${preview.count} images` : undefined,
        activityStatusLabel(item.status),
        item.metric &&
        item.metric !== activityStatusLabel(item.status)
          ? item.metric
          : undefined,
      ]
        .filter(Boolean)
        .join(", ")}
      title={[preview.name, item.title ?? item.metric]
        .filter(Boolean)
        .join(" · ")}
      onClick={props.onToggle}
    >
      <span className="activity-tile-thumb">
        {src && !failed ? (
          <img
            className={loaded ? "is-loaded" : undefined}
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setLoadedSrc(src)}
            onError={() => setBrokenSrc(src)}
          />
        ) : null}
        {!loaded ? (
          <span className="activity-tile-thumb-skeleton" aria-hidden="true">
            <Icon name="image" size={16} />
          </span>
        ) : null}
        {preview.count > 1 ? (
          <span className="activity-tile-image-count" aria-hidden="true">
            ×{preview.count}
          </span>
        ) : null}
      </span>
      <span className="activity-tile-meta">{item.metric ?? ""}</span>
      {item.status !== "completed" ? (
        <span className="activity-tile-dot" aria-hidden="true" />
      ) : null}
    </button>
  );
}

/**
 * Agent activity as a wrapping tile grid.
 *
 * Every step is a thumb-size button. Selecting one opens the step inline, on
 * its own line under the row of the selected tile, like a disclosure - never a
 * modal. The grid height is the only cost; the transcript keeps scrolling.
 *
 * This is the only renderer. The chat and the assistant dock differ in their
 * adapters - and therefore in what a detail panel can show - not in the grid,
 * the counts, the status rules, or the keyboard model.
 */
export function ActivityTiles<T>(props: ActivityTilesProps<T>) {
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const [located, setLocated] = useState<{ id: string; token: number }>();
  const [insertAfter, setInsertAfter] = useState(-1);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const ownerID = useId();
  const onStepOpenChangeRef = useRef(props.onStepOpenChange);
  onStepOpenChangeRef.current = props.onStepOpenChange;
  const flat = useMemo(() => flattenActivity(props.items), [props.items]);
  const openIndex = flat.findIndex((entry) => entry.item.id === openId);
  const errors = flat.filter((entry) => entry.item.status === "error").length;
  const running = flat.some((entry) => entry.item.status === "running");

  const rowEndFor = (grid: HTMLElement, stepId: string): number | undefined => {
    const buttons = Array.from(
      grid.querySelectorAll<HTMLElement>(".activity-tile"),
    );
    const index = buttons.findIndex((node) => node.dataset.stepId === stepId);
    if (index < 0) return undefined;
    const top = buttons[index]!.getBoundingClientRect().top;
    let end = index;
    for (let next = index + 1; next < buttons.length; next += 1) {
      if (Math.abs(buttons[next]!.getBoundingClientRect().top - top) > 1) break;
      end = next;
    }
    return end;
  };

  const openStep = (id: string | undefined) => {
    if (id === undefined) {
      setOpenId(undefined);
      return;
    }
    const grid = gridRef.current;
    const end = grid ? rowEndFor(grid, id) : undefined;
    if (end !== undefined) setInsertAfter(end);
    setOpenId(id);
  };

  useEffect(() => {
    if (!openId) return;
    const grid = gridRef.current;
    if (!grid) return;
    const update = () => {
      const end = rowEndFor(grid, openId);
      if (end === undefined) return;
      setInsertAfter((current) => (current === end ? current : end));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [expanded, flat.length, openId]);

  useEffect(() => {
    if (!props.focusPartId || props.focusToken === undefined) {
      setLocated(undefined);
      return;
    }
    const match = flat.find(({ item }) => {
      const data = item.data as { part?: { type?: string; id?: string } } | undefined;
      return data?.part?.type === "tool" && data.part.id === props.focusPartId;
    });
    if (!match) return;
    setExpanded(true);
    setOpenId(undefined);
    setLocated({ id: match.item.id, token: props.focusToken });
  }, [flat, props.focusPartId, props.focusToken]);

  useEffect(() => {
    if (!expanded || !located) return;
    const grid = gridRef.current;
    if (!grid) return;
    const tile = Array.from(
      grid.querySelectorAll<HTMLElement>(".activity-tile"),
    ).find((node) => node.dataset.stepId === located.id);
    if (!tile) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = requestAnimationFrame(() => {
      tile.scrollIntoView({
        block: "center",
        behavior: reduced ? "auto" : "smooth",
      });
      tile.focus({ preventScroll: true });
    });
    const timer = window.setTimeout(() => {
      setLocated((current) =>
        current?.token === located.token ? undefined : current,
      );
    }, 2800);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [expanded, located]);

  useEffect(() => {
    onStepOpenChangeRef.current?.(ownerID, openId !== undefined);
  }, [openId, ownerID]);

  useEffect(() => {
    // Release this panel's ownership when it unmounts; otherwise a transcript
    // row that lazily renders away keeps the chat pinned out of bottom-follow.
    return () => onStepOpenChangeRef.current?.(ownerID, false);
  }, [ownerID]);

  useEffect(() => {
    if (openId === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || hasOpenModalDialog()) return;
      setOpenId(undefined);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openId]);

  if (props.items.length === 0) return null;

  const insertAt =
    openIndex >= 0 ? Math.max(openIndex, insertAfter) : -1;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const grid = gridRef.current;
    if (!grid) return;
    const buttons = Array.from(
      grid.querySelectorAll<HTMLButtonElement>(".activity-tile"),
    );
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    let next = current;
    if (event.key === "ArrowRight") next = Math.min(current + 1, buttons.length - 1);
    else if (event.key === "ArrowLeft") next = Math.max(current - 1, 0);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const rows: Array<{ top: number; items: number[] }> = [];
      buttons.forEach((button, index) => {
        const top = button.getBoundingClientRect().top;
        const row = rows.find((candidate) => Math.abs(candidate.top - top) <= 1);
        if (row) row.items.push(index);
        else rows.push({ top, items: [index] });
      });
      rows.sort((left, right) => left.top - right.top);
      const rowIndex = rows.findIndex((row) => row.items.includes(current));
      const target = rows[rowIndex + (event.key === "ArrowDown" ? 1 : -1)];
      if (target) {
        const currentRect = buttons[current]!.getBoundingClientRect();
        const center = currentRect.left + currentRect.width / 2;
        next = target.items.reduce((best, candidate) => {
          const rect = buttons[candidate]!.getBoundingClientRect();
          const bestRect = buttons[best]!.getBoundingClientRect();
          return Math.abs(rect.left + rect.width / 2 - center) <
            Math.abs(bestRect.left + bestRect.width / 2 - center)
            ? candidate
            : best;
        }, target.items[0]!);
      }
    } else return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  return (
    <article className={`agent-activity ${expanded ? "expanded" : "collapsed"}`}>
      <button
        className="agent-activity-toggle"
        type="button"
        aria-expanded={expanded}
        aria-label={`${props.label}: ${flat.length} ${flat.length === 1 ? "step" : "steps"}${errors > 0 ? `, ${errors} error${errors === 1 ? "" : "s"}` : ""}`}
        onClick={() => {
          if (expanded) setOpenId(undefined);
          setExpanded(!expanded);
        }}
      >
        <span className="agent-activity-label">{props.label}</span>
        <span className="agent-activity-count">
          {flat.length} {flat.length === 1 ? "step" : "steps"}
        </span>
        {errors > 0 ? (
          <span className="agent-activity-error">
            {errors} {errors === 1 ? "error" : "errors"}
          </span>
        ) : null}
        {running && errors === 0 ? (
          <span className="agent-activity-running">running</span>
        ) : null}
        {props.time ? (
          <time className="agent-activity-time">{props.time}</time>
        ) : null}
        <span className="agent-activity-chevron" aria-hidden="true">
          <Icon name="chevron-right" size={14} />
        </span>
      </button>

      {expanded ? null : (
        <div className="agent-activity-dots" aria-hidden="true">
          {flat.map(({ item }) =>
            item.preview ? (
              <ActivityImageDot
                key={item.id}
                preview={item.preview}
                client={props.client}
                resource={props.resource ?? EMPTY_RESOURCE}
              />
            ) : (
              <span
                className="activity-dot"
                key={item.id}
                data-kind={item.kind}
                data-status={item.status}
              />
            ),
          )}
        </div>
      )}

      {expanded ? (
        <div
          className="agent-activity-grid"
          role="group"
          aria-label={props.label}
          ref={gridRef}
          onKeyDown={onKeyDown}
        >
          {flat.map(({ item, depth }, index) => {
            const open = item.id === openId;
            const toggle = () => openStep(open ? undefined : item.id);
            return (
              <Fragment key={item.id}>
                {item.preview ? (
                  <ActivityImageTile
                    item={item as ActivityItem<unknown>}
                    flatId={item.id}
                    open={open}
                    located={located?.id === item.id}
                    depth={depth}
                    client={props.client}
                    resource={props.resource ?? EMPTY_RESOURCE}
                    onToggle={toggle}
                  />
                ) : (
                  <button
                    className="activity-tile"
                    type="button"
                    data-kind={item.kind}
                    data-icon={ACTIVITY_ICONS[item.kind]}
                    data-status={item.status}
                    data-open={open ? "true" : "false"}
                    data-step-id={item.id}
                    {...(located?.id === item.id ? { "data-located": "true" } : {})}
                    {...(depth > 0 ? { "data-depth": depth } : {})}
                    aria-expanded={open}
                    aria-label={[
                      item.label,
                      activityStatusLabel(item.status),
                      item.metric &&
                      item.metric !== activityStatusLabel(item.status)
                        ? item.metric
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    title={item.title ?? item.metric}
                    onClick={toggle}
                  >
                    <Icon name={ACTIVITY_ICONS[item.kind]} size={18} />
                    <span className="activity-tile-meta">{item.metric ?? ""}</span>
                    {item.status !== "completed" ? (
                      <span className="activity-tile-dot" aria-hidden="true" />
                    ) : null}
                  </button>
                )}
                {openIndex >= 0 && index === insertAt
                  ? props.renderDetail({
                      item: flat[openIndex]!.item,
                      index: openIndex,
                      total: flat.length,
                      onClose: () => openStep(undefined),
                      ...(flat[openIndex - 1]
                        ? { onPrev: () => openStep(flat[openIndex - 1]!.item.id) }
                        : {}),
                      ...(flat[openIndex + 1]
                        ? { onNext: () => openStep(flat[openIndex + 1]!.item.id) }
                        : {}),
                    })
                  : null}
              </Fragment>
            );
          })}
        </div>
      ) : null}
    </article>
  );
}
