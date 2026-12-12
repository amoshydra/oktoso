export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Content is painted with `translate(x, y) scale(scale)` from its top-left. */
export interface Transform {
  scale: number;
  x: number;
  y: number;
}

export const MIN_VIEWER_SCALE = 0.05;
export const MAX_VIEWER_SCALE = 12;
export const VIEWER_FIT_PADDING = 24;

export function clampScale(
  scale: number,
  min = MIN_VIEWER_SCALE,
  max = MAX_VIEWER_SCALE,
): number {
  if (!Number.isFinite(scale)) return min;
  return Math.min(max, Math.max(min, scale));
}

/**
 * Whole content visible, centred, at natural size or smaller. Upscaling a wide
 * diagram to fill the viewport only moves the labels further apart, so the fit
 * scale never exceeds 1.
 */
export function fitTransform(
  content: Size,
  viewport: Size,
  padding = VIEWER_FIT_PADDING,
): Transform {
  if (
    content.width <= 0 ||
    content.height <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return { scale: 1, x: 0, y: 0 };
  }
  const availableWidth = Math.max(1, viewport.width - padding * 2);
  const availableHeight = Math.max(1, viewport.height - padding * 2);
  const scale = clampScale(
    Math.min(1, availableWidth / content.width, availableHeight / content.height),
  );
  return {
    scale,
    x: (viewport.width - content.width * scale) / 2,
    y: (viewport.height - content.height * scale) / 2,
  };
}

/** Zoom while keeping the content point under `point` fixed on screen. */
export function zoomAt(
  current: Transform,
  factor: number,
  point: Point,
  min = MIN_VIEWER_SCALE,
  max = MAX_VIEWER_SCALE,
): Transform {
  if (!Number.isFinite(factor) || factor <= 0) return current;
  const scale = clampScale(current.scale * factor, min, max);
  if (scale === current.scale) return current;
  const ratio = scale / current.scale;
  return {
    scale,
    x: point.x - (point.x - current.x) * ratio,
    y: point.y - (point.y - current.y) * ratio,
  };
}

export function panBy(current: Transform, dx: number, dy: number): Transform {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return current;
  return { ...current, x: current.x + dx, y: current.y + dy };
}

/**
 * Keep the content on screen: centred while it is smaller than the viewport,
 * otherwise edge-locked so it cannot be dragged into empty space.
 */
export function clampTransform(
  transform: Transform,
  content: Size,
  viewport: Size,
): Transform {
  const scaledWidth = content.width * transform.scale;
  const scaledHeight = content.height * transform.scale;
  const x =
    scaledWidth <= viewport.width
      ? (viewport.width - scaledWidth) / 2
      : Math.min(0, Math.max(viewport.width - scaledWidth, transform.x));
  const y =
    scaledHeight <= viewport.height
      ? (viewport.height - scaledHeight) / 2
      : Math.min(0, Math.max(viewport.height - scaledHeight, transform.y));
  return { scale: transform.scale, x, y };
}

/** Percentage shown in the viewer toolbar, relative to natural size. */
export function zoomPercent(scale: number): number {
  return Math.round(scale * 100);
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
