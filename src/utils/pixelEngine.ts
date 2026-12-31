import type { EditorLayer, EditorProfile, SelectionRect, TileRowClash } from '../types/editor';
import { hexToRgb } from '../data/palettes';

export const BAYER_2X2 = [
  [0, 2],
  [3, 1],
];

export const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export const BAYER_8X8: number[][] = Array.from({ length: 8 }, (_, y) =>
  Array.from({ length: 8 }, (_, x) => {
    const q = BAYER_4X4[y & 3][x & 3];
    const hi = ((y >= 4 ? 1 : 0) << 1) | (x >= 4 ? 1 : 0);
    // Quadrant order matches BAYER_2X2: TL=0, BR=1, TR=2, BL=3
    const add = hi === 0 ? 0 : hi === 1 ? 2 : hi === 2 ? 3 : 1;
    return q * 4 + add;
  })
);

export const CLUSTER_4X4 = [
  [12, 5, 6, 13],
  [4, 0, 1, 7],
  [11, 3, 2, 8],
  [15, 10, 9, 14],
];

export function createEmptyLayer(
  id: string,
  name: string,
  width: number,
  height: number,
  spriteColor = 15,
  rowCCDefault = false
): EditorLayer {
  return {
    id,
    name,
    visible: true,
    locked: false,
    pixels: new Uint8Array(width * height),
    spriteColor,
    rowColors: new Array(height).fill(spriteColor),
    rowCC: new Array(height).fill(rowCCDefault),
    earlyClock: false,
    ignoreCollision: false,
  };
}

export function cloneLayer(layer: EditorLayer): EditorLayer {
  return {
    ...layer,
    pixels: new Uint8Array(layer.pixels),
    rowColors: [...layer.rowColors],
    rowCC: [...layer.rowCC],
  };
}

/**
 * Composites visible layers into a single indexed pixel buffer.
 * Handles:
 *  - bitmap & tilemap_8x1: standard bottom-to-top painter's order (index 0 transparent on upper layers)
 *  - sprite_mode1: bottom-to-top using each layer's single spriteColor
 *  - sprite_mode2: authentic V9938 hardware stacking!
 *      For each row y, if upper layer has rowCC[y] === true AND lower pixel is non-zero,
 *      the displayed color is bitwise OR: (lowerColor | upperColor) & 0x0F!
 *      If upper layer has rowCC[y] === false, upper pixel replaces lower pixel directly.
 */
export function compositeLayers(
  layers: EditorLayer[],
  width: number,
  height: number,
  mode: EditorProfile['constraintMode'],
  isolateLayerId?: string | null
): Uint8Array {
  const out = new Uint8Array(width * height);
  const activeLayers = isolateLayerId
    ? layers.filter((l) => l.id === isolateLayerId)
    : layers.filter((l) => l.visible);

  if (mode === 'sprite_mode2') {
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width;
      for (const layer of activeLayers) {
        const layerColor = (layer.rowColors[y] ?? layer.spriteColor) & 0x0f;
        const cc = Boolean(layer.rowCC[y]);
        for (let x = 0; x < width; x++) {
          const i = rowOffset + x;
          if (layer.pixels[i] !== 0) {
            const lower = out[i];
            if (cc && lower !== 0) {
              out[i] = (lower | layerColor) & 0x0f;
            } else {
              out[i] = layerColor;
            }
          }
        }
      }
    }
    return out;
  }

  if (mode === 'sprite_mode1') {
    for (const layer of activeLayers) {
      const color = layer.spriteColor & 0x0f;
      for (let i = 0; i < out.length; i++) {
        if (layer.pixels[i] !== 0) {
          out[i] = color;
        }
      }
    }
    return out;
  }

  if (mode === 'sprite_topdown') {
    for (const layer of activeLayers) {
      for (let i = 0; i < out.length; i++) {
        const val = layer.pixels[i] & 0x0f;
        if (val !== 0) {
          out[i] = val;
        }
      }
    }
    return out;
  }

  // Bitmap / tilemap: bottom layer sets base including 0; upper layers treat 0 as transparent
  activeLayers.forEach((layer, layerIdx) => {
    for (let i = 0; i < out.length; i++) {
      const val = layer.pixels[i];
      if (layerIdx === 0) {
        out[i] = val;
      } else if (val !== 0) {
        out[i] = val;
      }
    }
  });
  return out;
}

/**
 * Returns the detailed MSX2 Sprite Mode 2 OR-combination trace for a specific pixel (x, y).
 */
export function getSpriteMode2PixelTrace(
  layers: EditorLayer[],
  width: number,
  x: number,
  y: number
) {
  let running = 0;
  const idx = y * width + x;
  return layers
    .filter((l) => l.visible)
    .map((layer) => {
      const opaque = layer.pixels[idx] !== 0;
      const color = (layer.rowColors[y] ?? layer.spriteColor) & 0x0f;
      const cc = Boolean(layer.rowCC[y]);
      if (opaque) {
        running = cc && running !== 0 ? (running | color) & 0x0f : color;
      }
      return {
        layerName: layer.name,
        color,
        cc,
        opaque,
        runningColor: running,
      };
    });
}

/**
 * Computes the MSX2 Sprite Mode 2 hardware color table byte for a row:
 * Bit 7 = EC (Early Clock), Bit 6 = CC (OR combine), Bit 5 = IC (Ignore collision), Bits 3..0 = Color (0..15)
 */
export function encodeSpriteMode2ColorByte(layer: EditorLayer, y: number): number {
  const color = (layer.rowColors[y] ?? layer.spriteColor) & 0x0f;
  const cc = layer.rowCC[y] ? 0x40 : 0;
  const ic = layer.ignoreCollision ? 0x20 : 0;
  const ec = layer.earlyClock ? 0x80 : 0;
  return ec | cc | ic | color;
}

/**
 * Detects MSX1/MSX2 SCREEN 2 / SCREEN 4 tile row clashes (> 2 unique colors in an 8x1 row).
 */
export function detectTileRowClashes(
  pixels: Uint8Array,
  width: number,
  height: number
): TileRowClash[] {
  const clashes: TileRowClash[] = [];
  const tilesX = Math.floor(width / 8);
  const tilesY = Math.floor(height / 8);

  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      for (let r = 0; r < 8; r++) {
        const y = ty * 8 + r;
        const startX = tx * 8;
        const seen = new Set<number>();
        for (let dx = 0; dx < 8; dx++) {
          seen.add(pixels[y * width + startX + dx]);
        }
        if (seen.size > 2) {
          clashes.push({
            tileX: tx,
            tileY: ty,
            row: r,
            absY: y,
            uniqueColors: Array.from(seen).sort((a, b) => a - b),
          });
        }
      }
    }
  }
  return clashes;
}

/**
 * When Strict 8x1 Tile Row mode is on, ensures setting (x, y) to newColor leaves at most 2 colors
 * in that 8x1 horizontal tile row by replacing the least-frequent third color with newColor.
 */
export function getEnforcedTileRowColorPixels(
  buf: Uint8Array,
  width: number,
  x: number,
  y: number,
  newColor: number
): void {
  const startX = Math.floor(x / 8) * 8;
  const rowStart = y * width + startX;
  const counts = new Map<number, number>();
  for (let dx = 0; dx < 8; dx++) {
    const val = buf[rowStart + dx];
    if (startX + dx === x) continue;
    counts.set(val, (counts.get(val) || 0) + 1);
  }
  buf[y * width + x] = newColor;
  if (!counts.has(newColor) && counts.size >= 2) {
    // Keep the most frequent existing color alongside newColor
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const keepColor = sorted[0][0];
    for (let dx = 0; dx < 8; dx++) {
      const i = rowStart + dx;
      if (buf[i] !== newColor && buf[i] !== keepColor) {
        buf[i] = keepColor;
      }
    }
  }
}

export function getBresenhamLine(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const pts: [number, number][] = [];
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  let cx = x0;
  let cy = y0;
  while (true) {
    pts.push([cx, cy]);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return pts;
}

export function getRectPoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean
): [number, number][] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const pts: [number, number][] = [];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) {
        pts.push([x, y]);
      }
    }
  }
  return pts;
}

export function getEllipsePoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean
): [number, number][] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = (maxX - minX) / 2;
  const ry = (maxY - minY) / 2;
  const pts: [number, number][] = [];

  if (rx < 0.5 && ry < 0.5) return [[minX, minY]];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const nx = rx > 0 ? (x - cx) / (rx + 0.35) : 0;
      const ny = ry > 0 ? (y - cy) / (ry + 0.35) : 0;
      const d = nx * nx + ny * ny;
      if (filled) {
        if (d <= 1.0) pts.push([x, y]);
      } else {
        // Check edge membership by looking at distance
        const inside = d <= 1.0;
        if (!inside) continue;
        const left = rx > 0 ? (x - 1 - cx) / (rx + 0.35) : 0;
        const right = rx > 0 ? (x + 1 - cx) / (rx + 0.35) : 0;
        const up = ry > 0 ? (y - 1 - cy) / (ry + 0.35) : 0;
        const down = ry > 0 ? (y + 1 - cy) / (ry + 0.35) : 0;
        const isEdge =
          left * left + ny * ny > 1.0 ||
          right * right + ny * ny > 1.0 ||
          nx * nx + up * up > 1.0 ||
          nx * nx + down * down > 1.0;
        if (isEdge) pts.push([x, y]);
      }
    }
  }
  return pts;
}

export function getBrushOffsets(size: number): [number, number][] {
  if (size <= 1) return [[0, 0]];
  const start = -Math.floor((size - 1) / 2);
  const end = start + size - 1;
  const pts: [number, number][] = [];
  for (let dy = start; dy <= end; dy++) {
    for (let dx = start; dx <= end; dx++) {
      pts.push([dx, dy]);
    }
  }
  return pts;
}

export function floodFill(
  buf: Uint8Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  newColor: number
): boolean {
  if (startX < 0 || startX >= width || startY < 0 || startY >= height) return false;
  const target = buf[startY * width + startX];
  if (target === newColor) return false;

  const stack: [number, number][] = [[startX, startY]];
  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    const idx = y * width + x;
    if (buf[idx] !== target) continue;
    buf[idx] = newColor;
    if (x > 0) stack.push([x - 1, y]);
    if (x < width - 1) stack.push([x + 1, y]);
    if (y > 0) stack.push([x, y - 1]);
    if (y < height - 1) stack.push([x, y + 1]);
  }
  return true;
}

export function flipBufferHorizontal(
  buf: Uint8Array,
  width: number,
  height: number,
  sel?: SelectionRect | null
): Uint8Array {
  const out = new Uint8Array(buf);
  const sx = sel ? sel.x : 0;
  const sy = sel ? sel.y : 0;
  const sw = sel ? sel.w : width;
  const sh = sel ? sel.h : height;
  for (let y = sy; y < sy + sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dstX = sx + x;
      const srcX = sx + (sw - 1 - x);
      out[y * width + dstX] = buf[y * width + srcX];
    }
  }
  return out;
}

export function flipBufferVertical(
  buf: Uint8Array,
  width: number,
  height: number,
  sel?: SelectionRect | null
): Uint8Array {
  const out = new Uint8Array(buf);
  const sx = sel ? sel.x : 0;
  const sy = sel ? sel.y : 0;
  const sw = sel ? sel.w : width;
  const sh = sel ? sel.h : height;
  for (let y = 0; y < sh; y++) {
    const dstY = sy + y;
    const srcY = sy + (sh - 1 - y);
    for (let x = sx; x < sx + sw; x++) {
      out[dstY * width + x] = buf[srcY * width + x];
    }
  }
  return out;
}

export function shiftBuffer(
  buf: Uint8Array,
  width: number,
  height: number,
  dx: number,
  dy: number
): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const ny = (y + dy + height) % height;
    for (let x = 0; x < width; x++) {
      const nx = (x + dx + width) % width;
      out[ny * width + nx] = buf[y * width + x];
    }
  }
  return out;
}

/**
 * Helper to draw indexed pixels to an RGBA ImageData buffer
 */
export function renderIndexedToRgba(
  pixels: Uint8Array,
  width: number,
  height: number,
  palette: string[],
  transparentZero: boolean
): ImageData {
  const img = new ImageData(width, height);
  const data = img.data;
  const rgbCache: [number, number, number][] = palette.map((h) => hexToRgb(h));

  for (let i = 0; i < pixels.length; i++) {
    const idx = pixels[i];
    const p = i * 4;
    if (transparentZero && idx === 0) {
      data[p] = 0;
      data[p + 1] = 0;
      data[p + 2] = 0;
      data[p + 3] = 0;
    } else {
      const rgb = rgbCache[idx] || rgbCache[0] || [0, 0, 0];
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = 255;
    }
  }
  return img;
}
