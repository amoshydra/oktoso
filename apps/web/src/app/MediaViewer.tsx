import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { useDialogBack } from "./dialog-history";
import { trapTabKey } from "./focus";
import {
  closeViewer,
  useViewerRequest,
  type ViewerRequest,
} from "./viewer-store";
import {
  clampTransform,
  distanceBetween,
  fitTransform,
  midpoint,
  panBy,
  zoomAt,
  zoomPercent,
  type Point,
  type Size,
  type Transform,
} from "./zoom";

const ZOOM_STEP = 1.4;
const TAP_SLOP = 8;
const DOUBLE_TAP_MS = 320;
const PAN_STEP = 48;

function localPoint(stage: HTMLElement, clientX: number, clientY: number): Point {
  const rect = stage.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

/**
 * Full-screen pan and zoom for diagrams, images, and wide tables.
 *
 * The viewer owns one interaction model on every device: drag or arrow keys to
 * pan, wheel or pinch to zoom, double-tap to toggle fit and detail. Diagrams
 * are SVG and stay sharp at any scale; raster images and charts get the same
 * surface so their labels are readable on a phone.
 */
export function MediaViewer() {
  const request = useViewerRequest();
  useDialogBack(Boolean(request), closeViewer);
  if (!request) return null;
  return createPortal(
    <ViewerSheet key={request.id} request={request} />,
    document.body,
  );
}

function ViewerSheet({ request }: { request: ViewerRequest }) {
  const surfaceRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const sizeRef = useRef<Size>({ width: 0, height: 0 });
  const pointers = useRef(new Map<number, Point>());
  const lastTap = useRef<{ at: number; point: Point } | null>(null);
  const gesture = useRef<
    | {
        mode: "pan" | "pinch";
        last?: Point;
        distance?: number;
        midpoint?: Point;
        moved: boolean;
        start: Point;
      }
    | undefined
  >(undefined);

  const [transform, setTransform] = useState<Transform>({
    scale: 1,
    x: 0,
    y: 0,
  });
  const [ready, setReady] = useState(false);

  const viewport = useCallback((): Size | undefined => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    return { width: stage.clientWidth, height: stage.clientHeight };
  }, []);

  const clamp = useCallback((next: Transform) => {
    const stage = stageRef.current;
    if (!stage) return next;
    return clampTransform(next, sizeRef.current, {
      width: stage.clientWidth,
      height: stage.clientHeight,
    });
  }, []);

  const fit = useCallback(() => {
    const view = viewport();
    if (!view) return;
    setTransform(fitTransform(sizeRef.current, view));
  }, [viewport]);

  /**
   * Tables start at natural size so their first columns are readable on a
   * phone; diagrams and images start fitted so their shape is visible.
   */
  const initialView = useCallback(
    (view: Size): Transform =>
      request.kind === "table"
        ? clampTransform({ scale: 1, x: 0, y: 0 }, sizeRef.current, view)
        : fitTransform(sizeRef.current, view),
    [request.kind],
  );

  const measure = useCallback(() => {
    const content = contentRef.current;
    const view = viewport();
    if (!content || !view) return;
    const width = content.offsetWidth;
    const height = content.offsetHeight;
    if (width <= 0 || height <= 0) return;
    const next = { width, height };
    sizeRef.current = next;
    setTransform(initialView(view));
    setReady(true);
  }, [initialView, viewport]);

  const toggleZoom = useCallback(
    (point: Point) => {
      const view = viewport();
      if (!view) return;
      setTransform((current) => {
        const fitScale = fitTransform(sizeRef.current, view).scale;
        if (current.scale > fitScale * 1.05) {
          return fitTransform(sizeRef.current, view);
        }
        const target = Math.min(2.5, fitScale * 2.5);
        return clamp(zoomAt(current, target / current.scale, point));
      });
    },
    [clamp, viewport],
  );

  const previousFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const dialog = surfaceRef.current;
    if (!dialog) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      const previous = previousFocus.current;
      previousFocus.current = null;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (sizeRef.current.width === 0) return;
      const view = viewport();
      if (!view) return;
      if (request.kind === "table") {
        setTransform((current) =>
          clampTransform(current, sizeRef.current, view),
        );
      } else {
        setTransform(fitTransform(sizeRef.current, view));
      }
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [request.kind, viewport]);

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const navigation = request.artifact ?? request.navigation;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeViewer();
        return;
      }
      if (event.key === "Tab") {
        event.stopImmediatePropagation();
        trapTabKey(event, surfaceRef.current);
        return;
      }
      if (
        navigation &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        event.preventDefault();
        if (event.key === "ArrowLeft") navigation.onPrev?.();
        else navigation.onNext?.();
        return;
      }
      const stage = stageRef.current;
      if (!stage) return;
      const center = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setTransform((current) => clamp(zoomAt(current, ZOOM_STEP, center)));
        return;
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setTransform((current) => clamp(zoomAt(current, 1 / ZOOM_STEP, center)));
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        fit();
        return;
      }
      const step = event.shiftKey ? PAN_STEP * 3 : PAN_STEP;
      const delta =
        event.key === "ArrowLeft"
          ? { x: step, y: 0 }
          : event.key === "ArrowRight"
            ? { x: -step, y: 0 }
            : event.key === "ArrowUp"
              ? { x: 0, y: step }
              : event.key === "ArrowDown"
                ? { x: 0, y: -step }
                : undefined;
      if (delta) {
        event.preventDefault();
        setTransform((current) => clamp(panBy(current, delta.x, delta.y)));
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [clamp, fit]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = localPoint(stage, event.clientX, event.clientY);
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
      setTransform((current) => clamp(zoomAt(current, factor, point)));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [clamp]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    stage.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    if (pointers.current.size === 1) {
      gesture.current = {
        mode: "pan",
        last: point,
        moved: false,
        start: point,
      };
      return;
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      gesture.current = {
        mode: "pinch",
        distance: distanceBetween(a, b),
        midpoint: midpoint(a, b),
        moved: true,
        start: point,
      };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage || !pointers.current.has(event.pointerId)) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    const active = gesture.current;
    if (!active) return;

    if (active.mode === "pan" && pointers.current.size === 1) {
      const last = active.last ?? point;
      const dx = point.x - last.x;
      const dy = point.y - last.y;
      if (
        !active.moved &&
        distanceBetween(active.start, point) > TAP_SLOP
      ) {
        active.moved = true;
      }
      if (dx !== 0 || dy !== 0) {
        setTransform((current) => clamp(panBy(current, dx, dy)));
      }
      active.last = point;
      return;
    }

    if (active.mode === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const nextDistance = distanceBetween(a, b);
      const nextMidpoint = midpoint(a, b);
      if (
        active.distance &&
        active.distance > 0 &&
        active.midpoint &&
        nextDistance > 0
      ) {
        const anchor = localPoint(stage, nextMidpoint.x, nextMidpoint.y);
        const factor = nextDistance / active.distance;
        const dx = nextMidpoint.x - active.midpoint.x;
        const dy = nextMidpoint.y - active.midpoint.y;
        setTransform((current) =>
          clamp(panBy(zoomAt(current, factor, anchor), dx, dy)),
        );
      }
      active.distance = nextDistance;
      active.midpoint = nextMidpoint;
      active.moved = true;
    }
  };

  const endPointer = (
    event: ReactPointerEvent<HTMLDivElement>,
    allowTap: boolean,
  ) => {
    const stage = stageRef.current;
    const active = gesture.current;
    const point = { x: event.clientX, y: event.clientY };
    const tracked = pointers.current.delete(event.pointerId);
    if (stage?.hasPointerCapture(event.pointerId)) {
      stage.releasePointerCapture(event.pointerId);
    }
    if (!tracked) return;

    if (pointers.current.size === 0) {
      if (allowTap && stage && active?.mode === "pan" && !active.moved) {
        const local = localPoint(stage, point.x, point.y);
        const now = performance.now();
        const previous = lastTap.current;
        if (
          previous &&
          now - previous.at < DOUBLE_TAP_MS &&
          distanceBetween(previous.point, local) < 24
        ) {
          lastTap.current = null;
          toggleZoom(local);
        } else {
          lastTap.current = { at: now, point: local };
        }
      }
      gesture.current = undefined;
      return;
    }

    if (pointers.current.size === 1) {
      const [only] = [...pointers.current.values()];
      if (only) {
        gesture.current = {
          mode: "pan",
          last: only,
          moved: true,
          start: only,
        };
      }
    }
  };

  const zoomBy = (factor: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const center = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
    setTransform((current) => clamp(zoomAt(current, factor, center)));
  };

  const label =
    request.kind === "diagram"
      ? "Diagram"
      : request.kind === "table"
        ? "Table"
        : "Image";

  return (
    <dialog
      className="media-viewer"
      aria-labelledby="media-viewer-title"
      aria-describedby="media-viewer-hint"
      ref={surfaceRef}
      onCancel={(event) => {
        event.preventDefault();
        closeViewer();
      }}
    >
      <header className="media-viewer-bar">
        <h2 className="media-viewer-title" id="media-viewer-title">
          {request.title || label}
        </h2>
        <span className="media-viewer-zoom" aria-hidden="true">
          {zoomPercent(transform.scale)}%
        </span>
        <div className="media-viewer-actions">
          <button
            className="media-viewer-action"
            type="button"
            aria-label="Zoom out"
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            <Icon name="minus" size={16} />
          </button>
          <button
            className="media-viewer-action"
            type="button"
            aria-label="Zoom in"
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            <Icon name="plus" size={16} />
          </button>
          <button
            className="media-viewer-action"
            type="button"
            aria-label="Fit to screen"
            onClick={fit}
          >
            <Icon name="fit" size={16} />
          </button>
          <button
            className="media-viewer-action"
            type="button"
            aria-label="Close viewer"
            ref={closeRef}
            onClick={closeViewer}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      </header>
      <div className="media-viewer-body">
        {navigation?.onPrev ? (
          <button
            className="media-viewer-nav prev"
            type="button"
            aria-label="Previous image"
            onClick={navigation.onPrev}
          >
            <Icon name="chevron-left" size={16} />
          </button>
        ) : null}
        <div
          className="media-viewer-stage"
          ref={stageRef}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => endPointer(event, true)}
          onPointerCancel={(event) => endPointer(event, false)}
        >
          <div
            className="media-viewer-content"
            ref={contentRef}
            data-kind={request.kind}
            data-ready={ready ? "true" : "false"}
            style={{
              transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            }}
          >
            {request.kind === "image" ? (
              <img
                className="media-viewer-image"
                src={request.src}
                alt={request.alt ?? ""}
                draggable={false}
                onLoad={measure}
              />
            ) : request.kind === "table" ? (
              <div
                className="media-viewer-html"
                dangerouslySetInnerHTML={{ __html: request.html ?? "" }}
              />
            ) : (
              <div
                className="media-viewer-svg"
                dangerouslySetInnerHTML={{ __html: request.svg ?? "" }}
              />
            )}
          </div>
        </div>
        {navigation?.onNext ? (
          <button
            className="media-viewer-nav next"
            type="button"
            aria-label="Next image"
            onClick={navigation.onNext}
          >
            <Icon name="chevron-right" size={16} />
          </button>
        ) : null}
      </div>
      {request.artifact ? (
        <div className="media-viewer-artifact">
          <span className="media-viewer-artifact-count">
            {request.artifact.index + 1} of {request.artifact.total}
          </span>
          <span className="media-viewer-artifact-meta">
            {request.artifact.meta}
          </span>
          {request.artifact.onLocate ? (
            <button
              className="btn small media-viewer-locate"
              type="button"
              onClick={request.artifact.onLocate}
            >
              <Icon name="message" size={13} />
              Show in chat
            </button>
          ) : null}
        </div>
      ) : null}
      <p className="media-viewer-hint" id="media-viewer-hint">
        {navigation?.onPrev || navigation?.onNext
          ? "Drag to pan · Pinch or scroll to zoom · ← → switch images · Double-tap to fit"
          : "Drag to pan · Pinch or scroll to zoom · Double-tap to fit"}
      </p>
    </dialog>
  );
}
