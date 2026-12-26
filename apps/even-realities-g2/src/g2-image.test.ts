import { describe, expect, it } from "vitest";
import {
  FIT_WIDTH_PAN_STEP,
  PHOTO_HEIGHT,
  PHOTO_TILES,
  PHOTO_WIDTH,
  TILE_HEIGHT,
  TILE_WIDTH,
  clampFitWidthPan,
  crc32,
  encodeGreyPng,
  fitBox,
  fitWidthGeometry,
  fitWidthWindowPixels,
  imageMime,
  tilePixels,
  toGreyLevels,
} from "./g2-image";

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

describe("photo fitting", () => {
  it("letterboxes a 3:2 photo inside the 2:1 panel", () => {
    expect(fitBox(1200, 800, 576, 288)).toEqual({
      dx: 72,
      dy: 0,
      dw: 432,
      dh: 288,
    });
  });

  it("letterboxes a portrait photo with bars on both sides", () => {
    expect(fitBox(800, 1200, 576, 288)).toEqual({
      dx: 192,
      dy: 0,
      dw: 192,
      dh: 288,
    });
  });

  it("letterboxes a very wide photo with bars above and below", () => {
    expect(fitBox(2400, 800, 576, 288)).toEqual({
      dx: 0,
      dy: 48,
      dw: 576,
      dh: 192,
    });
  });

  it("leaves an exact match untouched", () => {
    expect(fitBox(576, 288, 576, 288)).toEqual({
      dx: 0,
      dy: 0,
      dw: 576,
      dh: 288,
    });
  });

  it("fits a 3:2 photo inside the 3:1 band", () => {
    expect(fitBox(1200, 800, 288, 96)).toEqual({
      dx: 72,
      dy: 0,
      dw: 144,
      dh: 96,
    });
  });

  it("cuts a full-screen grey plane into four tiles", () => {
    const pixels = new Uint8Array(PHOTO_WIDTH * PHOTO_HEIGHT);
    pixels.forEach((_, index) => {
      pixels[index] = (index % PHOTO_WIDTH) % 256;
    });
    const tiles = Array.from({ length: PHOTO_TILES }, (_, index) =>
      tilePixels(pixels, PHOTO_WIDTH, index),
    );
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile).toHaveLength(TILE_WIDTH * TILE_HEIGHT);
    }
    expect(tiles[0]![0]).toBe(0);
    expect(tiles[1]![0]).toBe(288 % 256);
    expect(tiles[2]![0]).toBe(0);
    expect(tiles[3]![0]).toBe(288 % 256);
  });
});

describe("fit-width geometry and panning", () => {
  it("enables vertical panning only when width-fit is taller than the panel", () => {
    expect(fitWidthGeometry(1200, 800)).toEqual({
      width: PHOTO_WIDTH,
      height: 384,
      maxPan: 96,
      pannable: true,
    });
    expect(fitWidthGeometry(1080, 1920)).toEqual({
      width: PHOTO_WIDTH,
      height: 1024,
      maxPan: 736,
      pannable: true,
    });
    // 2:1 already fills the panel width in fit-whole mode.
    expect(fitWidthGeometry(1200, 600)).toEqual({
      width: PHOTO_WIDTH,
      height: PHOTO_HEIGHT,
      maxPan: 0,
      pannable: false,
    });
    expect(fitWidthGeometry(2400, 800)).toEqual({
      width: PHOTO_WIDTH,
      height: 192,
      maxPan: 0,
      pannable: false,
    });
    expect(fitWidthGeometry(0, 800).pannable).toBe(false);
  });

  it("clamps pan offsets and uses one tile row per pan step", () => {
    expect(FIT_WIDTH_PAN_STEP).toBe(TILE_HEIGHT);
    expect(clampFitWidthPan(-20, 300)).toBe(0);
    expect(clampFitWidthPan(144, 300)).toBe(144);
    expect(clampFitWidthPan(900, 300)).toBe(300);
    expect(clampFitWidthPan(Number.NaN, 300)).toBe(0);
  });

  it("slices the width-fit viewport from the shared grey plane", () => {
    const height = 400;
    const pixels = new Uint8Array(PHOTO_WIDTH * height);
    for (let y = 0; y < height; y += 1) {
      pixels.fill(y % 256, y * PHOTO_WIDTH, (y + 1) * PHOTO_WIDTH);
    }
    const plane = {
      width: PHOTO_WIDTH,
      height,
      maxPan: height - PHOTO_HEIGHT,
      pixels,
    };
    const top = fitWidthWindowPixels(plane, 0);
    expect(top).toHaveLength(PHOTO_WIDTH * PHOTO_HEIGHT);
    expect(top[0]).toBe(0);
    expect(top[(PHOTO_HEIGHT - 1) * PHOTO_WIDTH]).toBe(287 % 256);

    const panned = fitWidthWindowPixels(plane, 50);
    expect(panned[0]).toBe(50);
    expect(panned[(PHOTO_HEIGHT - 1) * PHOTO_WIDTH]).toBe(337 % 256);

    const bottom = fitWidthWindowPixels(plane, 999);
    expect(bottom[0]).toBe(112 % 256);
    expect(bottom[(PHOTO_HEIGHT - 1) * PHOTO_WIDTH]).toBe(399 % 256);
  });
});

describe("grey levels", () => {
  it("quantises a flat field to one of sixteen levels", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(0);
    for (let index = 0; index < 16; index += 1) {
      rgba[index * 4] = 128;
      rgba[index * 4 + 1] = 128;
      rgba[index * 4 + 2] = 128;
      rgba[index * 4 + 3] = 255;
    }
    const grey = toGreyLevels(rgba, 4, 4, { levels: 16, dither: false });
    expect(grey).toHaveLength(16);
    expect(new Set(grey)).toEqual(new Set([136]));
  });

  it("keeps every sample inside the 16-level palette", () => {
    const rgba = new Uint8ClampedArray(64 * 64 * 4);
    for (let index = 0; index < 64 * 64; index += 1) {
      const value = (index * 7) % 256;
      rgba[index * 4] = value;
      rgba[index * 4 + 1] = value;
      rgba[index * 4 + 2] = value;
      rgba[index * 4 + 3] = 255;
    }
    const grey = toGreyLevels(rgba, 64, 64, { dither: false });
    const step = 255 / 15;
    for (const value of grey) {
      expect(Math.round(value / step) * step).toBe(value);
    }
  });

  function greyRgba(values: number[]): Uint8ClampedArray {
    const rgba = new Uint8ClampedArray(values.length * 4);
    values.forEach((value, index) => {
      rgba[index * 4] = value;
      rgba[index * 4 + 1] = value;
      rgba[index * 4 + 2] = value;
      rgba[index * 4 + 3] = 255;
    });
    return rgba;
  }

  it("auto-contrast stretches a narrow range to black and white", () => {
    const values = [
      100, 100, 150, 150,
      100, 100, 150, 150,
      100, 100, 150, 150,
      100, 100, 150, 150,
    ];
    const grey = toGreyLevels(greyRgba(values), 4, 4, {
      autoContrast: true,
      dither: false,
      gamma: 1,
      sharpen: 0,
    });
    expect(new Set(grey)).toEqual(new Set([0, 255]));
  });

  it("leaves letterbox bars black when a region is given", () => {
    const grey = toGreyLevels(greyRgba(new Array(8).fill(200)), 4, 2, {
      region: { dx: 2, dy: 0, dw: 2, dh: 2 },
      dither: false,
      autoContrast: true,
      gamma: 0.9,
      sharpen: 0.45,
    });
    expect(grey[0]).toBe(0);
    expect(grey[1]).toBe(0);
    expect(grey[2]).toBeGreaterThan(0);
    expect(grey[3]).toBeGreaterThan(0);
  });

  it("lifts mid-tones with gamma below one", () => {
    const flat = toGreyLevels(greyRgba([128]), 1, 1, { dither: false });
    const lifted = toGreyLevels(greyRgba([128]), 1, 1, {
      dither: false,
      gamma: 0.8,
    });
    expect(lifted[0]!).toBeGreaterThan(flat[0]!);
  });

  it("sharpens an edge", () => {
    const values = [
      50, 50, 50, 50,
      50, 50, 50, 50,
      50, 50, 50, 50,
      200, 200, 200, 200,
    ];
    const plain = toGreyLevels(greyRgba(values), 4, 4, { dither: false });
    const sharp = toGreyLevels(greyRgba(values), 4, 4, {
      dither: false,
      sharpen: 0.45,
    });
    expect(sharp).not.toEqual(plain);
  });

  it("keeps dithered values on the 16-level palette with serpentine scanning", () => {
    const values = Array.from({ length: 16 * 16 }, (_, index) => (index * 7) % 256);
    const grey = toGreyLevels(greyRgba(values), 16, 16, {
      autoContrast: true,
      gamma: 0.9,
      sharpen: 0.45,
    });
    const step = 255 / 15;
    for (const value of grey) {
      expect(Math.round(value / step) * step).toBe(value);
    }
  });
});

describe("PNG encoding", () => {
  it("matches the PNG IEND checksum", () => {
    expect(crc32(new TextEncoder().encode("IEND"))).toBe(0xae426082);
  });

  it("writes a colour-type-0 PNG with recoverable scanlines", async () => {
    const width = 4;
    const height = 3;
    const pixels = new Uint8Array([0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187]);
    const png = await encodeGreyPng(width, height, pixels);

    expect([...png.slice(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(ascii(png, 12, 4)).toBe("IHDR");
    const header = new DataView(png.buffer, png.byteOffset + 16, 13);
    expect(header.getUint32(0, false)).toBe(width);
    expect(header.getUint32(4, false)).toBe(height);
    expect(header.getUint8(8)).toBe(8);
    expect(header.getUint8(9)).toBe(0);

    const idatLength = new DataView(png.buffer, png.byteOffset + 33, 4).getUint32(0, false);
    expect(ascii(png, 37, 4)).toBe("IDAT");
    const idat = png.slice(41, 41 + idatLength);
    const raw = new Uint8Array(
      await new Response(
        new Blob([idat as unknown as BlobPart])
          .stream()
          .pipeThrough(new DecompressionStream("deflate")),
      ).arrayBuffer(),
    );
    expect(raw).toHaveLength(height * (width + 1));
    for (let y = 0; y < height; y += 1) {
      expect(raw[y * (width + 1)]).toBe(0);
      expect([
        ...raw.slice(y * (width + 1) + 1, (y + 1) * (width + 1)),
      ]).toEqual([
        ...pixels.slice(y * width, (y + 1) * width),
      ]);
    }
  });

  it("rejects a plane that does not fill the image", async () => {
    await expect(encodeGreyPng(2, 2, new Uint8Array(3))).rejects.toThrow(
      /does not match/,
    );
  });
});

describe("image sniffing", () => {
  it("identifies the formats Telegram returns", () => {
    expect(imageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(imageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(
      imageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45])),
    ).toBe("image/webp");
    expect(imageMime(new Uint8Array([0, 1, 2]))).toBe("application/octet-stream");
  });
});
