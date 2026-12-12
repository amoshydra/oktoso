import { describe, expect, it } from "vitest";
import {
  clampScale,
  clampTransform,
  fitTransform,
  midpoint,
  panBy,
  zoomAt,
  zoomPercent,
} from "./zoom";

describe("fitTransform", () => {
  it("fits a wide diagram inside the padded viewport and centres it", () => {
    const result = fitTransform(
      { width: 1000, height: 500 },
      { width: 600, height: 400 },
      20,
    );
    expect(result.scale).toBeCloseTo(0.56);
    expect(result.x).toBeCloseTo((600 - 560) / 2);
    expect(result.y).toBeCloseTo((400 - 280) / 2);
  });

  it("never upscales content past its natural size", () => {
    const result = fitTransform(
      { width: 120, height: 80 },
      { width: 1200, height: 800 },
    );
    expect(result.scale).toBe(1);
    expect(result.x).toBe((1200 - 120) / 2);
  });

  it("falls back to identity before the content has a size", () => {
    expect(fitTransform({ width: 0, height: 0 }, { width: 800, height: 600 })).toEqual(
      { scale: 1, x: 0, y: 0 },
    );
  });
});

describe("zoomAt", () => {
  it("keeps the point under the cursor fixed", () => {
    const before = { scale: 1, x: 40, y: 20 };
    const point = { x: 100, y: 80 };
    const after = zoomAt(before, 2, point);
    const contentPoint = {
      x: (point.x - before.x) / before.scale,
      y: (point.y - before.y) / before.scale,
    };
    expect(after.scale).toBe(2);
    expect(after.x + contentPoint.x * after.scale).toBeCloseTo(point.x);
    expect(after.y + contentPoint.y * after.scale).toBeCloseTo(point.y);
  });

  it("clamps at the maximum scale and ignores invalid factors", () => {
    const atMax = zoomAt({ scale: 12, x: 0, y: 0 }, 2, { x: 0, y: 0 });
    expect(atMax.scale).toBe(12);
    expect(zoomAt({ scale: 1, x: 5, y: 5 }, 0, { x: 0, y: 0 })).toEqual({
      scale: 1,
      x: 5,
      y: 5,
    });
    expect(zoomAt({ scale: 1, x: 5, y: 5 }, Number.NaN, { x: 0, y: 0 })).toEqual({
      scale: 1,
      x: 5,
      y: 5,
    });
  });
});

describe("clampScale", () => {
  it("keeps a finite scale inside the bounds", () => {
    expect(clampScale(0.0001)).toBe(0.05);
    expect(clampScale(50)).toBe(12);
    expect(clampScale(2)).toBe(2);
    expect(clampScale(Number.NaN)).toBe(0.05);
  });
});

describe("clampTransform", () => {
  const content = { width: 400, height: 300 };

  it("re-centres content smaller than the viewport", () => {
    expect(
      clampTransform({ scale: 1, x: 900, y: -400 }, content, {
        width: 800,
        height: 600,
      }),
    ).toEqual({ scale: 1, x: 200, y: 150 });
  });

  it("edge-locks content larger than the viewport", () => {
    const viewport = { width: 200, height: 150 };
    expect(
      clampTransform({ scale: 1, x: 50, y: -900 }, content, viewport),
    ).toEqual({ scale: 1, x: 0, y: -150 });
    expect(
      clampTransform({ scale: 1, x: -900, y: 50 }, content, viewport),
    ).toEqual({ scale: 1, x: -200, y: 0 });
  });
});

describe("helpers", () => {
  it("pans by a delta", () => {
    expect(panBy({ scale: 2, x: 10, y: 10 }, -4, 6)).toEqual({
      scale: 2,
      x: 6,
      y: 16,
    });
  });

  it("computes midpoint and rounds the zoom percentage", () => {
    expect(midpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 });
    expect(zoomPercent(0.564)).toBe(56);
  });
});
