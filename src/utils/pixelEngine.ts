import type {
  ConstraintMode,
  EditorLayer,
  EditorProfile,
  PixelClipboard,
  SelectionRect,
  TileRowClash,
} from '../types/editor';
import { findNearestPaletteIndex, hexToRgb } from '../data/palettes';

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

function rgbDistSq(a: [number, number, number], b: [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
}

/**
 * Builds a lookup table mapping each source palette index in `clipboard` to the best
 * matching color index in `targetPalette` for the target hardware mode.
 * Returns -1 for transparent source pixels so pasting skips them without erasing.
 */
export function buildPasteRemap(
  clipboard: PixelClipboard,
  targetPalette: string[],
  targetMode: ConstraintMode
): Int16Array {
  const isTargetSprite =
    targetMode === 'sprite_mode1' ||
    targetMode === 'sprite_mode2' ||
    targetMode === 'sprite_topdown';
  const maxSrc = Math.max(clipboard.paletteHex.length, 256);
  const remap = new Int16Array(maxSrc).fill(-1);
  const normTarget = targetPalette.map((h) => h.toUpperCase());

  for (let i = 0; i < maxSrc; i++) {
    if (clipboard.transparentZero && i === 0) {
      remap[i] = -1; // keep transparent (skip destination pixel)
      continue;
    }
    const srcHex = clipboard.paletteHex[i]?.toUpperCase();
    if (!srcHex) {
      if (i < targetPalette.length && !(isTargetSprite && i === 0)) {
        remap[i] = i;
      }
      continue;
    }
    // Preserve exact palette index if the hex matches directly
    if (i < normTarget.length && normTarget[i] === srcHex && !(isTargetSprite && i === 0)) {
      remap[i] = i;
      continue;
    }
    // Otherwise check for an exact hex match elsewhere (skip index 0 for sprites)
    const startIdx = isTargetSprite && targetPalette.length > 1 ? 1 : 0;
    let exactMatch = -1;
    for (let j = startIdx; j < normTarget.length; j++) {
      if (normTarget[j] === srcHex) {
        exactMatch = j;
        break;
      }
    }
    if (exactMatch >= 0) {
      remap[i] = exactMatch;
      continue;
    }
    // Nearest perceptual RGB match inside target palette
    const [r, g, b] = hexToRgb(srcHex);
    remap[i] = findNearestPaletteIndex(r, g, b, targetPalette, isTargetSprite);
  }
  return remap;
}

export interface ConstrainedPasteResult {
  /** Destination pixel buffer copy (for single-layer preview and commit) */
  pixels: Uint8Array;
  /** Preview color buffer showing the exact hardware-constrained appearance */
  previewColors: Uint8Array;
  /** Per-row target colors written in sprite_mode2 mode */
  rowColorUpdates: Map<number, number>;
  /** Dominant sprite color written in sprite_mode1 mode */
  spriteColorUpdate: number | null;
  /** Coordinates written (for drawing the paste outline / commit filtering) */
  touchedMask: Uint8Array;
}

/**
 * Applies a clipboard paste onto a target buffer at (pasteX, pasteY), strictly respecting
 * the target editing mode's hardware rules:
 * - sprite_topdown: 16 colors (1..15) per pixel, transparent 0 skipped
 * - sprite_mode2: 1-bit mask + dominant color per scanline row (rowColors[y])
 * - sprite_mode1: 1-bit mask + single dominant color for the plane (spriteColor)
 * - tilemap_8x1 (strictTileMode): <= 2 colors per 8x1 horizontal tile row
 * - bitmap: nearest color in target palette (4, 16, or 256 colors)
 */
export function computeConstrainedPaste(
  clipboard: PixelClipboard,
  pasteX: number,
  pasteY: number,
  basePixels: Uint8Array,
  basePreviewColors: Uint8Array,
  width: number,
  height: number,
  constraintMode: ConstraintMode,
  strictTileMode: boolean,
  targetPalette: string[],
  existingRowColors?: number[],
  existingSpriteColor?: number,
  occupiedMask?: Uint8Array | null
): ConstrainedPasteResult {
  const remap = buildPasteRemap(clipboard, targetPalette, constraintMode);
  const pixels = new Uint8Array(basePixels);
  const previewColors = new Uint8Array(basePreviewColors);
  const touchedMask = new Uint8Array(width * height);
  const rowColorUpdates = new Map<number, number>();
  let spriteColorUpdate: number | null = null;

  const isMode1 = constraintMode === 'sprite_mode1';
  const isMode2 = constraintMode === 'sprite_mode2';
  const isTopDown = constraintMode === 'sprite_topdown';

  // Per-row & global color counts for Mode 2 / Mode 1
  const rowCounts = new Map<number, Map<number, number>>();
  const globalCounts = new Map<number, number>();
  // Track touched 8x1 tile rows for strict tilemap enforcement
  const touchedTileRows = new Map<string, Set<number>>();

  for (let sy = 0; sy < clipboard.height; sy++) {
    const dy = pasteY + sy;
    if (dy < 0 || dy >= height) continue;
    for (let sx = 0; sx < clipboard.width; sx++) {
      const dx = pasteX + sx;
      if (dx < 0 || dx >= width) continue;
      const di = dy * width + dx;
      if (occupiedMask && !occupiedMask[di]) continue;

      const srcIdx = clipboard.indices[sy * clipboard.width + sx];
      const mapped = remap[srcIdx];
      if (mapped < 0) continue; // transparent source pixel skipped

      touchedMask[di] = 1;

      if (isMode1 || isMode2) {
        pixels[di] = 1;
        previewColors[di] = mapped & 0x0f;
        let rc = rowCounts.get(dy);
        if (!rc) {
          rc = new Map<number, number>();
          rowCounts.set(dy, rc);
        }
        rc.set(mapped & 0x0f, (rc.get(mapped & 0x0f) || 0) + 1);
        globalCounts.set(mapped & 0x0f, (globalCounts.get(mapped & 0x0f) || 0) + 1);
      } else if (isTopDown) {
        const col = mapped & 0x0f;
        pixels[di] = col;
        previewColors[di] = col;
      } else {
        pixels[di] = mapped;
        previewColors[di] = mapped;
        if (constraintMode === 'tilemap_8x1' && strictTileMode) {
          const tx = Math.floor(dx / 8);
          const key = `${tx},${dy}`;
          let pastedCols = touchedTileRows.get(key);
          if (!pastedCols) {
            pastedCols = new Set<number>();
            touchedTileRows.set(key, pastedCols);
          }
          pastedCols.add(mapped);
        }
      }
    }
  }

  // MSX2 Mode 2: collapse each pasted row to its dominant color (1 color/row/plane)
  if (isMode2) {
    rowCounts.forEach((counts, dy) => {
      const best = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
      const chosen = best ? best[0] : (existingRowColors?.[dy] ?? 15) & 0x0f;
      rowColorUpdates.set(dy, chosen);
      for (let x = 0; x < width; x++) {
        const di = dy * width + x;
        if (touchedMask[di]) {
          previewColors[di] = chosen;
        }
      }
    });
  }

  // MSX1 Mode 1: collapse entire pasted region to its single dominant color
  if (isMode1 && globalCounts.size > 0) {
    const best = Array.from(globalCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    const chosen = best ? best[0] : (existingSpriteColor ?? 15) & 0x0f;
    spriteColorUpdate = chosen;
    for (let i = 0; i < touchedMask.length; i++) {
      if (touchedMask[i]) {
        previewColors[i] = chosen;
      }
    }
  }

  // SCREEN 2 / SCREEN 4: enforce <= 2 unique colors per touched 8x1 tile row
  if (constraintMode === 'tilemap_8x1' && strictTileMode && touchedTileRows.size > 0) {
    const rgbCache = targetPalette.map((h) => hexToRgb(h));
    touchedTileRows.forEach((pastedCols, key) => {
      const [tx, dy] = key.split(',').map(Number);
      const startX = tx * 8;
      const rowStart = dy * width + startX;
      const counts = new Map<number, number>();
      for (let dx = 0; dx < 8; dx++) {
        const c = pixels[rowStart + dx];
        counts.set(c, (counts.get(c) || 0) + 1);
      }
      if (counts.size <= 2) return;

      // Prefer most frequent colors; tie-break in favor of pasted colors
      const sorted = Array.from(counts.entries()).sort((a, b) => {
        const scoreA = a[1] + (pastedCols.has(a[0]) ? 0.5 : 0);
        const scoreB = b[1] + (pastedCols.has(b[0]) ? 0.5 : 0);
        return scoreB - scoreA;
      });
      const keep0 = sorted[0][0];
      const keep1 = sorted[1][0];
      const rgb0 = rgbCache[keep0] || [0, 0, 0];
      const rgb1 = rgbCache[keep1] || [0, 0, 0];

      for (let dx = 0; dx < 8; dx++) {
        const di = rowStart + dx;
        const c = pixels[di];
        if (c === keep0 || c === keep1) continue;
        const rc = rgbCache[c] || [0, 0, 0];
        const chosen = rgbDistSq(rc, rgb0) <= rgbDistSq(rc, rgb1) ? keep0 : keep1;
        pixels[di] = chosen;
        previewColors[di] = chosen;
      }
    });
  }

  return {
    pixels,
    previewColors,
    rowColorUpdates,
    spriteColorUpdate,
    touchedMask,
  };
}
