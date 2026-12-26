/**
 * Image pipeline for the Even G2.
 *
 * The panel is 576x288, 4-bit greyscale (16 shades of green). An image
 * container is capped at 288x144, so a full-screen photo is a 2x2 grid of four
 * tiles and the chat overlay is two stacked tiles. Each tile is sent to
 * `bridge.updateImageRawData` as an encoded PNG.
 *
 * The photo is fitted (never cropped), then toned for the green 4-bit panel:
 * auto-contrast stretch, a light unsharp mask, a slight gamma lift, and
 * serpentine Floyd-Steinberg dithering to the 16-level palette.
 */

export const PHOTO_WIDTH = 576;
export const PHOTO_HEIGHT = 288;
export const TILE_WIDTH = 288;
export const TILE_HEIGHT = 144;
export const PHOTO_COLUMNS = PHOTO_WIDTH / TILE_WIDTH;
export const PHOTO_ROWS = PHOTO_HEIGHT / TILE_HEIGHT;
export const PHOTO_TILES = PHOTO_COLUMNS * PHOTO_ROWS;
export const PHOTO_LEVELS = 16;
/** Pixel size of the right-side chat overlay (two 288x144 tiles stacked). */
export const OVERLAY_PIXEL_WIDTH = 288;
export const OVERLAY_PIXEL_HEIGHT = 288;

export interface FitBox {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface FitWidthGeometry {
  /** Scaled width, always the full 576 px panel width. */
  width: number;
  height: number;
  /** Largest vertical offset for a 576x288 viewport. */
  maxPan: number;
  /** True when width-fit is taller than the panel and can pan vertically. */
  pannable: boolean;
}

/** One swipe pans the width-fitted photo by one 288x144 tile row (144 px). */
export const FIT_WIDTH_PAN_STEP = TILE_HEIGHT;

/**
 * Geometry for the width-fitted mode: scale the source so it fills all 576 px
 * horizontally. Only images whose scaled height exceeds 288 px need panning;
 * wide images already fit the panel width in the default whole-photo view.
 */
export function fitWidthGeometry(
  srcWidth: number,
  srcHeight: number,
): FitWidthGeometry {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: PHOTO_WIDTH, height: 0, maxPan: 0, pannable: false };
  }
  const height = Math.max(
    1,
    Math.round((srcHeight * PHOTO_WIDTH) / srcWidth),
  );
  return {
    width: PHOTO_WIDTH,
    height,
    maxPan: Math.max(0, height - PHOTO_HEIGHT),
    pannable: height > PHOTO_HEIGHT,
  };
}

export function clampFitWidthPan(panY: number, maxPan: number): number {
  if (!Number.isFinite(panY) || !Number.isFinite(maxPan)) return 0;
  return Math.max(0, Math.min(Math.max(0, Math.round(maxPan)), Math.round(panY)));
}

/**
 * Scale the whole source to fit inside the destination and centre it, so a
 * photo is never cropped. Whatever is left over stays black (letterboxed).
 */
export function fitBox(
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): FitBox {
  if (srcWidth <= 0 || srcHeight <= 0 || dstWidth <= 0 || dstHeight <= 0) {
    return { dx: 0, dy: 0, dw: 0, dh: 0 };
  }
  const scale = Math.min(dstWidth / srcWidth, dstHeight / srcHeight);
  const dw = Math.min(dstWidth, Math.max(1, Math.round(srcWidth * scale)));
  const dh = Math.min(dstHeight, Math.max(1, Math.round(srcHeight * scale)));
  return {
    dx: Math.max(0, Math.round((dstWidth - dw) / 2)),
    dy: Math.max(0, Math.round((dstHeight - dh) / 2)),
    dw,
    dh,
  };
}

export function imageMime(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45
  ) {
    return "image/webp";
  }
  return "application/octet-stream";
}

export interface ToneOptions {
  levels?: number;
  dither?: boolean;
  /** Letterbox box: only this region is toned; everything else stays black. */
  region?: FitBox;
  /** Stretch the tonal range between the low/high percentiles. */
  autoContrast?: boolean;
  /** Display gamma exponent; below 1 lifts the mid-tones on the dim panel. */
  gamma?: number;
  /** Unsharp mask amount; 0 disables. */
  sharpen?: number;
}

export const PHOTO_GAMMA = 0.9;
export const PHOTO_SHARPEN = 0.45;
export const PHOTO_CONTRAST_CLIP = 0.01;

/** Default tone mapping for photos on the G2. */
export const PHOTO_TONE: ToneOptions = {
  autoContrast: true,
  gamma: PHOTO_GAMMA,
  sharpen: PHOTO_SHARPEN,
};

function regionBounds(
  width: number,
  height: number,
  region?: FitBox,
): FitBox {
  if (!region || region.dw <= 0 || region.dh <= 0) {
    return { dx: 0, dy: 0, dw: width, dh: height };
  }
  const dx = Math.max(0, Math.min(width, Math.round(region.dx)));
  const dy = Math.max(0, Math.min(height, Math.round(region.dy)));
  const dw = Math.max(0, Math.min(width - dx, Math.round(region.dw)));
  const dh = Math.max(0, Math.min(height - dy, Math.round(region.dh)));
  return { dx, dy, dw, dh };
}

function clamp255(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

/** Stretch the tonal range of the region between its clipped percentiles. */
function autoLevels(
  work: Float32Array,
  width: number,
  bounds: FitBox,
  clipFraction: number,
): void {
  const total = bounds.dw * bounds.dh;
  if (total <= 0) return;
  const histogram = new Uint32Array(256);
  for (let y = bounds.dy; y < bounds.dy + bounds.dh; y += 1) {
    for (let x = bounds.dx; x < bounds.dx + bounds.dw; x += 1) {
      histogram[Math.round(clamp255(work[y * width + x]!))]! += 1;
    }
  }
  const clip = Math.floor(total * clipFraction);
  let low = 0;
  let seen = 0;
  while (low < 255) {
    seen += histogram[low]!;
    if (seen > clip) break;
    low += 1;
  }
  let high = 255;
  seen = 0;
  while (high > 0) {
    seen += histogram[high]!;
    if (seen > clip) break;
    high -= 1;
  }
  const span = high - low;
  if (span < 4) return;
  const scale = 255 / span;
  for (let y = bounds.dy; y < bounds.dy + bounds.dh; y += 1) {
    for (let x = bounds.dx; x < bounds.dx + bounds.dw; x += 1) {
      const index = y * width + x;
      work[index] = clamp255((work[index]! - low) * scale);
    }
  }
}

/** 3x3 Gaussian unsharp mask, sampled within the region. */
function unsharp(
  work: Float32Array,
  width: number,
  bounds: FitBox,
  amount: number,
): void {
  if (bounds.dw < 2 || bounds.dh < 2) return;
  const source = work.slice();
  const at = (x: number, y: number): number => {
    const cx = x < bounds.dx ? bounds.dx : x >= bounds.dx + bounds.dw ? bounds.dx + bounds.dw - 1 : x;
    const cy = y < bounds.dy ? bounds.dy : y >= bounds.dy + bounds.dh ? bounds.dy + bounds.dh - 1 : y;
    return source[cy * width + cx]!;
  };
  for (let y = bounds.dy; y < bounds.dy + bounds.dh; y += 1) {
    for (let x = bounds.dx; x < bounds.dx + bounds.dw; x += 1) {
      const blur =
        (at(x - 1, y - 1) +
          at(x, y - 1) * 2 +
          at(x + 1, y - 1) +
          at(x - 1, y) * 2 +
          at(x, y) * 4 +
          at(x + 1, y) * 2 +
          at(x - 1, y + 1) +
          at(x, y + 1) * 2 +
          at(x + 1, y + 1)) /
        16;
      const index = y * width + x;
      work[index] = clamp255(work[index]! + amount * (work[index]! - blur));
    }
  }
}

function applyGamma(
  work: Float32Array,
  width: number,
  bounds: FitBox,
  gamma: number,
): void {
  if (gamma <= 0 || gamma === 1) return;
  for (let y = bounds.dy; y < bounds.dy + bounds.dh; y += 1) {
    for (let x = bounds.dx; x < bounds.dx + bounds.dw; x += 1) {
      const index = y * width + x;
      const normalized = clamp255(work[index]!) / 255;
      work[index] = Math.pow(normalized, gamma) * 255;
    }
  }
}

/**
 * Turn RGBA pixels into the 16-level grey palette.
 *
 * With no options this is a plain luminance quantise (optionally dithered).
 * Photo rendering passes `PHOTO_TONE` plus the fitted `region`: auto-levels,
 * unsharp, gamma, then serpentine Floyd-Steinberg error diffusion. Serpentine
 * scanning alternates direction each row so gradients do not pick up the
 * diagonal worm pattern of one-way diffusion, and the region clamp keeps the
 * letterbox bars pure black.
 */
export function toGreyLevels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: ToneOptions = {},
): Uint8Array {
  const levels = options.levels ?? PHOTO_LEVELS;
  const dither = options.dither ?? true;
  const bounds = regionBounds(width, height, options.region);
  const count = width * height;
  const work = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const alpha = (rgba[offset + 3] ?? 255) / 255;
    const luma =
      0.2126 * (rgba[offset] ?? 0) +
      0.7152 * (rgba[offset + 1] ?? 0) +
      0.0722 * (rgba[offset + 2] ?? 0);
    work[index] = luma * alpha;
  }

  if (options.autoContrast) {
    autoLevels(work, width, bounds, PHOTO_CONTRAST_CLIP);
  }
  if ((options.sharpen ?? 0) > 0) {
    unsharp(work, width, bounds, options.sharpen ?? 0);
  }
  if (options.gamma !== undefined && options.gamma !== 1) {
    applyGamma(work, width, bounds, options.gamma);
  }

  const steps = Math.max(2, levels) - 1;
  const step = 255 / steps;
  const out = new Uint8Array(count);
  const regionRight = bounds.dx + bounds.dw;
  const regionBottom = bounds.dy + bounds.dh;
  for (let y = bounds.dy; y < regionBottom; y += 1) {
    const reverse = dither && (y - bounds.dy) % 2 === 1;
    const startX = reverse ? regionRight - 1 : bounds.dx;
    const endX = reverse ? bounds.dx - 1 : regionRight;
    const delta = reverse ? -1 : 1;
    for (let x = startX; x !== endX; x += delta) {
      const index = y * width + x;
      const old = clamp255(work[index]!);
      const quantised = Math.round(old / step) * step;
      out[index] = clamp255(Math.round(quantised));
      if (!dither) continue;
      const error = old - quantised;
      const spread = (dx: number, dy: number, weight: number) => {
        const nx = x + dx * delta;
        const ny = y + dy;
        if (nx < bounds.dx || nx >= regionRight || ny >= regionBottom) return;
        work[ny * width + nx] += error * weight;
      };
      spread(1, 0, 7 / 16);
      spread(-1, 1, 3 / 16);
      spread(0, 1, 5 / 16);
      spread(1, 1, 1 / 16);
    }
  }
  return out;
}

/** Cut one 288x144 tile out of a 576x288 grey plane. */
export function tilePixels(
  pixels: Uint8Array,
  sourceWidth: number,
  index: number,
): Uint8Array {
  const column = index % PHOTO_COLUMNS;
  const row = Math.floor(index / PHOTO_COLUMNS);
  const left = column * TILE_WIDTH;
  const top = row * TILE_HEIGHT;
  const out = new Uint8Array(TILE_WIDTH * TILE_HEIGHT);
  for (let y = 0; y < TILE_HEIGHT; y += 1) {
    const start = (top + y) * sourceWidth + left;
    out.set(pixels.subarray(start, start + TILE_WIDTH), y * TILE_WIDTH);
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function uint32Be(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, false);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const body = concat([typeBytes, data]);
  return concat([
    uint32Be(data.length),
    body,
    uint32Be(crc32(body)),
  ]);
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as unknown as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Encode one grey plane as a colour-type-0 PNG (8-bit greyscale, filter 0).
 * Sixteen distinct values compress to a few kilobytes per G2 tile.
 */
export async function encodeGreyPng(
  width: number,
  height: number,
  pixels: Uint8Array,
): Promise<Uint8Array> {
  if (pixels.length !== width * height) {
    throw new Error("Grey plane size does not match the PNG dimensions.");
  }
  const stride = width + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    raw.set(
      pixels.subarray(y * width, (y + 1) * width),
      y * stride + 1,
    );
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  header[8] = 8;
  header[9] = 0;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", await deflate(raw)),
    pngChunk("IEND", new Uint8Array()),
  ]);
}

function drawFit(
  bitmap: CanvasImageSource & { width: number; height: number },
  width: number,
  height: number,
): { image: ImageData; box: FitBox } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas is unavailable.");
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  const box = fitBox(bitmap.width, bitmap.height, width, height);
  if (box.dw > 0 && box.dh > 0) {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      0,
      0,
      bitmap.width,
      bitmap.height,
      box.dx,
      box.dy,
      box.dw,
      box.dh,
    );
  }
  return { image: context.getImageData(0, 0, width, height), box };
}

async function encodePhotoTiles(
  pixels: Uint8Array,
  sourceWidth = PHOTO_WIDTH,
): Promise<Uint8Array[]> {
  return Promise.all(
    Array.from({ length: PHOTO_TILES }, (_, index) =>
      encodeGreyPng(
        TILE_WIDTH,
        TILE_HEIGHT,
        tilePixels(pixels, sourceWidth, index),
      ),
    ),
  );
}

export interface PhotoAnalysis {
  /** Four 288x144 tiles for the fit-whole view. */
  tiles: Uint8Array[];
  fitWidth: FitWidthGeometry;
}

/**
 * Decode a photo once and return both its fit-whole tiles and the geometry
 * needed to decide whether width-fit panning is available.
 */
export async function analyzePhoto(blob: Blob): Promise<PhotoAnalysis> {
  const bitmap = await createImageBitmap(blob);
  try {
    const { image, box } = drawFit(bitmap, PHOTO_WIDTH, PHOTO_HEIGHT);
    const grey = toGreyLevels(image.data, image.width, image.height, {
      ...PHOTO_TONE,
      region: box,
    });
    return {
      tiles: await encodePhotoTiles(grey),
      fitWidth: fitWidthGeometry(bitmap.width, bitmap.height),
    };
  } finally {
    bitmap.close();
  }
}

/** Decode any browser-supported image and return four host-ready PNG tiles. */
export async function photoTiles(blob: Blob): Promise<Uint8Array[]> {
  return (await analyzePhoto(blob)).tiles;
}

export interface FitWidthPlane {
  width: number;
  height: number;
  maxPan: number;
  /** Toned and dithered 16-level grey plane at full 576 px width. */
  pixels: Uint8Array;
}

/**
 * Scale a photo to 576 px wide, tone the whole height once, and keep the grey
 * plane so panning slices share stable contrast and dithering.
 */
export async function photoFitWidthPlane(blob: Blob): Promise<FitWidthPlane> {
  const bitmap = await createImageBitmap(blob);
  try {
    const geometry = fitWidthGeometry(bitmap.width, bitmap.height);
    if (geometry.height <= 0) throw new Error("Invalid image size.");
    const canvas = document.createElement("canvas");
    canvas.width = geometry.width;
    canvas.height = geometry.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas is unavailable.");
    context.fillStyle = "#000";
    context.fillRect(0, 0, geometry.width, geometry.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      0,
      0,
      bitmap.width,
      bitmap.height,
      0,
      0,
      geometry.width,
      geometry.height,
    );
    const image = context.getImageData(
      0,
      0,
      geometry.width,
      geometry.height,
    );
    const pixels = toGreyLevels(image.data, image.width, image.height, {
      ...PHOTO_TONE,
    });
    return {
      width: geometry.width,
      height: geometry.height,
      maxPan: geometry.maxPan,
      pixels,
    };
  } finally {
    bitmap.close();
  }
}

/** Slice the visible 576x288 viewport from a width-fitted grey plane. */
export function fitWidthWindowPixels(
  plane: FitWidthPlane,
  panY: number,
): Uint8Array {
  const top = clampFitWidthPan(panY, Math.max(0, plane.height - PHOTO_HEIGHT));
  const out = new Uint8Array(PHOTO_WIDTH * PHOTO_HEIGHT);
  const copyWidth = Math.min(PHOTO_WIDTH, plane.width);
  for (let y = 0; y < PHOTO_HEIGHT; y += 1) {
    const sourceY = top + y;
    if (sourceY >= plane.height) break;
    const start = sourceY * plane.width;
    out.set(plane.pixels.subarray(start, start + copyWidth), y * PHOTO_WIDTH);
  }
  return out;
}

/** Four host-ready PNG tiles for the current width-fit viewport. */
export async function fitWidthTiles(
  plane: FitWidthPlane,
  panY: number,
): Promise<Uint8Array[]> {
  return encodePhotoTiles(fitWidthWindowPixels(plane, panY));
}

/**
 * Two stacked 288x144 PNG tiles for the right-side chat overlay: the whole
 * photo fitted into a 288x288 square and split top/bottom.
 */
export async function photoOverlay(blob: Blob): Promise<Uint8Array[]> {
  const bitmap = await createImageBitmap(blob);
  try {
    const { image, box } = drawFit(
      bitmap,
      OVERLAY_PIXEL_WIDTH,
      OVERLAY_PIXEL_HEIGHT,
    );
    const grey = toGreyLevels(image.data, image.width, image.height, {
      ...PHOTO_TONE,
      region: box,
    });
    const tileSize = TILE_WIDTH * TILE_HEIGHT;
    return await Promise.all([
      encodeGreyPng(TILE_WIDTH, TILE_HEIGHT, grey.slice(0, tileSize)),
      encodeGreyPng(TILE_WIDTH, TILE_HEIGHT, grey.slice(tileSize)),
    ]);
  } finally {
    bitmap.close();
  }
}

/**
 * A synthetic photo for demo mode and for the login-free probe: a soft
 * gradient, a ring, and a caption — enough to judge fit, contrast and dither
 * without shipping an asset.
 */
export function demoPhoto(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1_200;
  canvas.height = 800;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");

  const gradient = context.createLinearGradient(0, 0, 1_200, 800);
  gradient.addColorStop(0, "#f4f7ff");
  gradient.addColorStop(0.45, "#7186a8");
  gradient.addColorStop(1, "#0b1018");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1_200, 800);

  context.strokeStyle = "#ffffff";
  context.lineWidth = 18;
  context.beginPath();
  context.arc(360, 400, 190, 0, Math.PI * 2);
  context.stroke();

  context.fillStyle = "#ffffff";
  context.font = "600 96px sans-serif";
  context.textBaseline = "middle";
  context.fillText("OCTIGRAM", 620, 400);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG encode failed."))),
      "image/png",
    );
  });
}
