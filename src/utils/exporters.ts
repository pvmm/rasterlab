import type { EditorLayer, EditorProfile, PalettePreset } from '../types/editor';
import {
  findNearestPaletteIndex,
  formatBinaryByte,
  formatHexByte,
  formatV9938PaletteBytes,
  getPaletteById,
  hexToRgb,
  resizePaletteForProfile,
} from '../data/palettes';
import {
  BAYER_2X2,
  BAYER_4X4,
  BAYER_8X8,
  CLUSTER_4X4,
  compositeLayers,
  encodeSpriteMode2ColorByte,
  renderIndexedToRgba,
} from './pixelEngine';
import {
  compileTopDownPatternToMode2,
  optimizePaletteForMode2,
  remapSpritePixels,
  type CompiledMode2Pattern,
  type PaletteOptimizationResult,
} from './spriteMode2Compiler';

export interface TopDownExportOptions {
  maxPlanes: number;
  allowCC: boolean;
  optimizePalette?: boolean;
  usePerSpriteMaxPlanes?: boolean;
  customPalettes?: PalettePreset[];
  activePalettePresetId?: string;
}

export interface TopDownPaletteGroup {
  paletteIndex: number; // 0..N-1
  paletteId: string;
  paletteName: string;
  originalPalette: string[];
  effectiveRgb333: [number, number, number][];
  effectivePalette: string[];
  patternIds: string[];
  patternNames: string[];
  optimization: PaletteOptimizationResult | null;
}

export interface PreparedTopDownExport {
  compiled: CompiledMode2Pattern[];
  patternPaletteIndices: number[]; // parallel to compiled[]
  paletteGroups: TopDownPaletteGroup[];
  effectiveRgb333: [number, number, number][];
  optimization: PaletteOptimizationResult | null;
}

export function prepareTopDownExport(
  profile: EditorProfile,
  layers: EditorLayer[],
  rgb333: [number, number, number][],
  spritePatterns?: { id: string; name: string; pixels: Uint8Array; paletteId?: string; maxLayers?: number }[],
  selectedPatternIds?: string[],
  options?: TopDownExportOptions,
  palette: string[] = []
): PreparedTopDownExport {
  const globalMaxPlanes = Math.max(1, Math.min(4, Math.floor(options?.maxPlanes ?? 4)));
  const usePerSpriteMax = options?.usePerSpriteMaxPlanes !== false;
  const allowCC = Boolean(options?.allowCC);
  const optimizePalette = options?.optimizePalette !== false;
  const customPalettes = options?.customPalettes || [];
  const fallbackPalId = options?.activePalettePresetId || profile.defaultPaletteId;

  const pool =
    spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;

  const clampPlanes = (v: number) => Math.max(1, Math.min(4, Math.floor(v)));

  const targets = pool
    ? pool.map((pat) => ({
        id: pat.id,
        name: pat.name,
        pixels: pat.pixels,
        paletteId: pat.paletteId || fallbackPalId,
        maxPlanes: usePerSpriteMax
          ? clampPlanes(pat.maxLayers ?? globalMaxPlanes)
          : globalMaxPlanes,
      }))
    : [
        {
          id: 'composed',
          name: 'Sprite',
          pixels: compositeLayers(layers, profile.width, profile.height, profile.constraintMode),
          paletteId: fallbackPalId,
          maxPlanes: globalMaxPlanes,
        },
      ];

  // Group sprites by their assigned paletteId (preserving first-seen order)
  const groupMap = new Map<string, number>();
  const rawGroups: {
    paletteId: string;
    targetIndices: number[];
  }[] = [];
  const patternPaletteIndices: number[] = [];

  targets.forEach((t, idx) => {
    let gIdx = groupMap.get(t.paletteId);
    if (gIdx === undefined) {
      gIdx = rawGroups.length;
      groupMap.set(t.paletteId, gIdx);
      rawGroups.push({ paletteId: t.paletteId, targetIndices: [] });
    }
    rawGroups[gIdx].targetIndices.push(idx);
    patternPaletteIndices.push(gIdx);
  });

  const compiled: CompiledMode2Pattern[] = new Array(targets.length);
  const paletteGroups: TopDownPaletteGroup[] = rawGroups.map((rg, paletteIndex) => {
    const preset = getPaletteById(rg.paletteId, customPalettes);
    const useActiveFallback =
      rg.paletteId === options?.activePalettePresetId && palette.length > 0 && rgb333.length > 0;
    const resolved = useActiveFallback
      ? {
          colors: [...palette],
          rgb333: rgb333.map((c) => [c[0], c[1], c[2]] as [number, number, number]),
        }
      : resizePaletteForProfile(preset, profile.maxColors, profile.paletteType);

    const groupTargets = rg.targetIndices.map((ti) => targets[ti]);
    const groupMaxPlanes = groupTargets.reduce((m, t) => Math.max(m, t.maxPlanes), 1);
    const optimization =
      optimizePalette && allowCC
        ? optimizePaletteForMode2(
            groupTargets,
            profile.width,
            profile.height,
            groupMaxPlanes,
            allowCC,
            resolved.rgb333,
            resolved.colors
          )
        : null;

    const effectiveRgb333 =
      optimization && optimization.changed ? optimization.rgb333 : resolved.rgb333;
    const effectivePalette =
      optimization && optimization.changed ? optimization.palette : resolved.colors;

    rg.targetIndices.forEach((ti) => {
      const t = targets[ti];
      const px =
        optimization && optimization.changed
          ? remapSpritePixels(t.pixels, optimization.oldToNew)
          : t.pixels;
      compiled[ti] = compileTopDownPatternToMode2(
        t.id,
        t.name,
        px,
        profile.width,
        profile.height,
        t.maxPlanes,
        allowCC
      );
    });

    return {
      paletteIndex,
      paletteId: rg.paletteId,
      paletteName: preset.name,
      originalPalette: resolved.colors,
      effectiveRgb333,
      effectivePalette,
      patternIds: groupTargets.map((t) => t.id),
      patternNames: groupTargets.map((t) => t.name),
      optimization,
    };
  });

  return {
    compiled,
    patternPaletteIndices,
    paletteGroups,
    effectiveRgb333: paletteGroups[0]?.effectiveRgb333 || rgb333,
    optimization: paletteGroups[0]?.optimization || null,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBytes(bytes: Uint8Array, filename: string): void {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  downloadBlob(new Blob([buffer], { type: 'application/octet-stream' }), filename);
}

export function downloadText(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([content], { type: mime }), filename);
}

/**
 * Adds standard 7-byte MSX BSAVE header (0xFE, startLO, startHI, endLO, endHI, execLO, execHI)
 */
export function wrapWithBSAVEHeader(data: Uint8Array, startAddr = 0x0000): Uint8Array {
  const endAddr = startAddr + data.length - 1;
  const out = new Uint8Array(7 + data.length);
  out[0] = 0xfe;
  out[1] = startAddr & 0xff;
  out[2] = (startAddr >> 8) & 0xff;
  out[3] = endAddr & 0xff;
  out[4] = (endAddr >> 8) & 0xff;
  out[5] = startAddr & 0xff;
  out[6] = (startAddr >> 8) & 0xff;
  out.set(data, 7);
  return out;
}

/**
 * Encodes V9938 16-color RGB333 palette into 32 hardware bytes
 */
export function buildV9938PaletteBytes(rgb333: [number, number, number][]): Uint8Array {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 16; i++) {
    const tri = rgb333[i] || [0, 0, 0];
    const [rb, g] = formatV9938PaletteBytes(tri[0], tri[1], tri[2]);
    bytes[i * 2] = rb;
    bytes[i * 2 + 1] = g;
  }
  return bytes;
}

/**
 * Encodes a sprite layer into authentic MSX hardware pattern bytes:
 * - For 8x8: 8 bytes (1 bit per pixel, MSB left)
 * - For 16x16: 32 bytes in MSX quadrant order: Top-Left (0..7), Bottom-Left (8..15), Top-Right (16..23), Bottom-Right (24..31)
 */
export function encodeSpritePatternBytes(layer: EditorLayer, width: number, height: number): Uint8Array {
  if (width === 8 && height === 8) {
    const bytes = new Uint8Array(8);
    for (let y = 0; y < 8; y++) {
      let b = 0;
      for (let x = 0; x < 8; x++) {
        if (layer.pixels[y * 8 + x] !== 0) {
          b |= 1 << (7 - x);
        }
      }
      bytes[y] = b;
    }
    return bytes;
  }

  // Standard 16x16 quadrant order (or general 8-wide chunks)
  const cols = Math.ceil(width / 8);
  const out: number[] = [];
  for (let qx = 0; qx < cols; qx++) {
    for (let y = 0; y < height; y++) {
      let b = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = qx * 8 + bit;
        if (x < width && layer.pixels[y * width + x] !== 0) {
          b |= 1 << (7 - bit);
        }
      }
      out.push(b);
    }
  }
  return Uint8Array.from(out);
}

/**
 * Encodes SCREEN 2 / SCREEN 4 tilemap data into authentic PGT (pattern), CT (color), and NT (name table) bytes.
 */
export function encodeTilemapTables(pixels: Uint8Array, width: number, height: number) {
  const tilesX = Math.floor(width / 8);
  const tilesY = Math.floor(height / 8);
  const pgt: number[] = [];
  const ct: number[] = [];
  const nt: number[] = [];

  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      nt.push((ty * tilesX + tx) & 0xff);
      for (let r = 0; r < 8; r++) {
        const y = ty * 8 + r;
        const startX = tx * 8;
        const counts = new Map<number, number>();
        for (let dx = 0; dx < 8; dx++) {
          const c = pixels[y * width + startX + dx] & 0x0f;
          counts.set(c, (counts.get(c) || 0) + 1);
        }
        const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        const bg = sorted[0]?.[0] ?? 0;
        const fg = sorted[1]?.[0] ?? bg;

        let patByte = 0;
        for (let dx = 0; dx < 8; dx++) {
          const c = pixels[y * width + startX + dx] & 0x0f;
          if (c === fg && fg !== bg) {
            patByte |= 1 << (7 - dx);
          }
        }
        pgt.push(patByte);
        ct.push(((fg & 0x0f) << 4) | (bg & 0x0f));
      }
    }
  }

  return {
    pgt: Uint8Array.from(pgt),
    ct: Uint8Array.from(ct),
    nt: Uint8Array.from(nt),
  };
}

export function encodeRawPatternPixels(pixels: Uint8Array, width: number, height: number): Uint8Array {
  if (width === 8 && height === 8) {
    const bytes = new Uint8Array(8);
    for (let y = 0; y < 8; y++) {
      let b = 0;
      for (let x = 0; x < 8; x++) {
        if (pixels[y * 8 + x] !== 0) {
          b |= 1 << (7 - x);
        }
      }
      bytes[y] = b;
    }
    return bytes;
  }

  // Standard 16x16 quadrant order (TL, BL, TR, BR)
  const cols = Math.ceil(width / 8);
  const out: number[] = [];
  for (let qx = 0; qx < cols; qx++) {
    for (let y = 0; y < height; y++) {
      let b = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = qx * 8 + bit;
        if (x < width && pixels[y * width + x] !== 0) {
          b |= 1 << (7 - bit);
        }
      }
      out.push(b);
    }
  }
  return Uint8Array.from(out);
}

/**
 * Generates authentic raw binary payload for any supported profile.
 * For sprite profiles, if spritePatterns is provided, exports the ordered pattern table
 * filtered to selectedPatternIds (if specified) followed by the active frame's color table.
 */
export function buildMSXBinary(
  profile: EditorProfile,
  layers: EditorLayer[],
  rgb333: [number, number, number][],
  includeBSAVE: boolean,
  includePalette: boolean,
  spritePatterns?: { id: string; name: string; pixels: Uint8Array; paletteId?: string; maxLayers?: number }[],
  selectedPatternIds?: string[],
  topDownOptions?: TopDownExportOptions
): { bytes: Uint8Array; summary: string } {
  const { width, height, constraintMode, maxColors } = profile;

  if (constraintMode === 'sprite_topdown') {
    const { compiled, paletteGroups } = prepareTopDownExport(
      profile,
      layers,
      rgb333,
      spritePatterns,
      selectedPatternIds,
      topDownOptions
    );
    const failed = compiled.filter((c) => !c.ok);
    if (failed.length > 0) {
      return {
        bytes: new Uint8Array(0),
        summary: `Check failed: ${failed.length} sprite(s) exceed their max stacked MSX2 Mode 2 plane limit`,
      };
    }

    const patChunks: number[] = [];
    const colChunks: number[] = [];
    let totalPlanes = 0;
    compiled.forEach((comp) => {
      for (let p = 0; p < comp.usedPlanes; p++) {
        patChunks.push(...encodeRawPatternPixels(comp.planePatterns[p], width, height));
        colChunks.push(...comp.planeColors[p]);
        totalPlanes++;
      }
    });
    const palChunks: number[] = [];
    if (includePalette && profile.paletteType === 'v9938_rgb333') {
      paletteGroups.forEach((g) => {
        palChunks.push(...buildV9938PaletteBytes(g.effectiveRgb333));
      });
    }
    const combined = Uint8Array.from([...patChunks, ...colChunks, ...palChunks]);
    const finalBytes = includeBSAVE ? wrapWithBSAVEHeader(combined, 0x0000) : combined;
    const reorderedCount = paletteGroups.filter((g) => g.optimization?.changed).length;
    const palNote = palChunks.length
      ? ` + ${palChunks.length}B (${paletteGroups.length} palette${paletteGroups.length === 1 ? '' : 's'})`
      : '';
    const reorderNote =
      reorderedCount > 0 ? ` · ${reorderedCount} palette${reorderedCount === 1 ? '' : 's'} reordered` : '';
    return {
      bytes: finalBytes,
      summary: `${compiled.length} sprite pattern(s) compiled to ${totalPlanes} MSX2 Mode 2 plane(s) · ${patChunks.length}B patterns + ${colChunks.length}B color tables${palNote}${reorderNote}`,
    };
  }

  if (constraintMode === 'sprite_mode2') {
    const pool = spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;

    const chunks: number[] = [];
    const colorChunks: number[] = [];
    const visible = layers.filter((l) => l.visible);

    if (pool) {
      pool.forEach((pat) => {
        chunks.push(...encodeRawPatternPixels(pat.pixels, width, height));
      });
    } else {
      visible.forEach((layer) => {
        chunks.push(...encodeSpritePatternBytes(layer, width, height));
      });
    }

    visible.forEach((layer) => {
      for (let y = 0; y < height; y++) {
        colorChunks.push(encodeSpriteMode2ColorByte(layer, y));
      }
    });

    const combined = Uint8Array.from([...chunks, ...colorChunks]);
    const finalBytes = includeBSAVE ? wrapWithBSAVEHeader(combined, 0x0000) : combined;
    return {
      bytes: finalBytes,
      summary: pool
        ? `${pool.length} pooled pattern(s) (${chunks.length}B SPGT) + ${visible.length} active plane color table(s) (${colorChunks.length}B, CC bit 6 encoded)`
        : `${visible.length} Mode 2 sprite plane(s) · ${chunks.length}B patterns + ${colorChunks.length}B color table (CC bit 6 encoded)`,
    };
  }

  if (constraintMode === 'sprite_mode1') {
    const pool = spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;
    const visible = layers.filter((l) => l.visible);
    const chunks: number[] = [];
    const colors: number[] = [];
    if (pool) {
      pool.forEach((pat) => {
        chunks.push(...encodeRawPatternPixels(pat.pixels, width, height));
      });
    } else {
      visible.forEach((layer) => {
        chunks.push(...encodeSpritePatternBytes(layer, width, height));
      });
    }
    visible.forEach((layer) => {
      colors.push(layer.spriteColor & 0x0f);
    });
    const combined = Uint8Array.from([...chunks, ...colors]);
    const finalBytes = includeBSAVE ? wrapWithBSAVEHeader(combined, 0x0000) : combined;
    return {
      bytes: finalBytes,
      summary: pool
        ? `${pool.length} pooled pattern(s) (${chunks.length}B) + ${colors.length}B color indices`
        : `${visible.length} Mode 1 sprite plane(s) · ${chunks.length}B patterns + ${colors.length}B color indices`,
    };
  }

  const composed = compositeLayers(layers, width, height, constraintMode);

  if (constraintMode === 'tilemap_8x1') {
    const { pgt, ct, nt } = encodeTilemapTables(composed, width, height);
    const palBytes = includePalette && profile.paletteType === 'v9938_rgb333' ? buildV9938PaletteBytes(rgb333) : new Uint8Array(0);
    const combined = new Uint8Array(pgt.length + ct.length + nt.length + palBytes.length);
    combined.set(pgt, 0);
    combined.set(ct, pgt.length);
    combined.set(nt, pgt.length + ct.length);
    if (palBytes.length > 0) combined.set(palBytes, pgt.length + ct.length + nt.length);
    const finalBytes = includeBSAVE ? wrapWithBSAVEHeader(combined, 0x0000) : combined;
    return {
      bytes: finalBytes,
      summary: `PGT ${pgt.length}B + CT ${ct.length}B + NT ${nt.length}B${palBytes.length ? ` + Palette ${palBytes.length}B` : ''}`,
    };
  }

  // Bitmap modes
  let raw: Uint8Array;
  let note = '';
  if (maxColors === 256) {
    // SCREEN 8: 1 byte per pixel (GRB332)
    raw = new Uint8Array(composed);
    note = `${raw.length}B raw 8bpp (GGGRRRBB)`;
  } else if (maxColors === 4) {
    // SCREEN 6: 4 pixels per byte (2bpp, MSB left)
    const rowBytes = Math.ceil(width / 4);
    raw = new Uint8Array(rowBytes * height);
    for (let y = 0; y < height; y++) {
      for (let bx = 0; bx < rowBytes; bx++) {
        let byte = 0;
        for (let i = 0; i < 4; i++) {
          const x = bx * 4 + i;
          const val = x < width ? composed[y * width + x] & 0x03 : 0;
          byte |= val << (6 - i * 2);
        }
        raw[y * rowBytes + bx] = byte;
      }
    }
    note = `${raw.length}B packed 2bpp (4 px/byte)`;
  } else {
    // SCREEN 5 / SCREEN 7: 2 pixels per byte (4bpp: high nibble left, low nibble right)
    const rowBytes = Math.ceil(width / 2);
    raw = new Uint8Array(rowBytes * height);
    for (let y = 0; y < height; y++) {
      for (let bx = 0; bx < rowBytes; bx++) {
        const x0 = bx * 2;
        const x1 = x0 + 1;
        const p0 = composed[y * width + x0] & 0x0f;
        const p1 = x1 < width ? composed[y * width + x1] & 0x0f : 0;
        raw[y * rowBytes + bx] = (p0 << 4) | p1;
      }
    }
    note = `${raw.length}B packed 4bpp (2 px/byte)`;
  }

  let payload = raw;
  if (includePalette && profile.paletteType === 'v9938_rgb333') {
    const palBytes = buildV9938PaletteBytes(rgb333);
    // Append palette at end (matches simple load convention)
    payload = new Uint8Array(raw.length + palBytes.length);
    payload.set(raw, 0);
    payload.set(palBytes, raw.length);
    note += ` + ${palBytes.length}B V9938 palette`;
  }

  return {
    bytes: includeBSAVE ? wrapWithBSAVEHeader(payload, 0x0000) : payload,
    summary: note,
  };
}

/**
 * Generates clean Z80 Assembly source code (.asm) with exact comments for MSX2 sprite CC OR bits!
 */
export function generateZ80AsmExport(
  profile: EditorProfile,
  layers: EditorLayer[],
  rgb333: [number, number, number][],
  labelPrefix = 'asset',
  spritePatterns?: { id: string; name: string; pixels: Uint8Array; paletteId?: string; maxLayers?: number }[],
  selectedPatternIds?: string[],
  topDownOptions?: TopDownExportOptions
): string {
  const safe = labelPrefix.replace(/[^a-zA-Z0-9_]/g, '_') || 'asset';
  const lines: string[] = [
    `; RasterLab Export — ${profile.name}`,
    `; Resolution: ${profile.width}x${profile.height} · ${profile.maxColors} colors · ${profile.constraintMode}`,
    '',
  ];

  const hexList = (arr: Uint8Array | number[]) =>
    Array.from(arr)
      .map((b) => `$${(b & 0xff).toString(16).toUpperCase().padStart(2, '0')}`)
      .join(', ');

  let exportPaletteGroups: TopDownPaletteGroup[] | null = null;

  if (profile.constraintMode === 'sprite_topdown') {
    const { compiled, patternPaletteIndices, paletteGroups } = prepareTopDownExport(
      profile,
      layers,
      rgb333,
      spritePatterns,
      selectedPatternIds,
      topDownOptions
    );
    exportPaletteGroups = paletteGroups;
    paletteGroups.forEach((g) => {
      if (g.optimization?.changed) {
        const mapping = g.optimization.swaps.map((s) => `${s.from}->${s.to}`).join(', ');
        lines.push(
          `; Palette #${g.paletteIndex} (${g.paletteName}) reordered: ${g.optimization.beforeTotalPlanes} -> ${g.optimization.afterTotalPlanes} plane(s) (${mapping})`
        );
      }
    });
    if (paletteGroups.some((g) => g.optimization?.changed)) lines.push('');
    const failed = compiled.filter((c) => !c.ok);
    if (failed.length > 0) {
      lines.push(
        `; Export blocked: ${failed.length} sprite(s) exceed their max stacked MSX2 Mode 2 plane limit.`
      );
      failed.forEach((f) => {
        lines.push(
          `;   ${f.name}: failing rows ${f.failingRows.map((r) => `#${r.y} (${r.uniqueColors.length} colors)`).join(', ')}`
        );
      });
    } else {
      compiled.forEach((comp, cIdx) => {
        const pIdx = patternPaletteIndices[cIdx] ?? 0;
        const palName = paletteGroups[pIdx]?.paletteName || 'Default';
        lines.push(
          `; === Sprite Pattern #${cIdx}: ${comp.name} (Palette #${pIdx}: ${palName}, ${comp.usedPlanes} Mode 2 plane(s)) ===`
        );
        for (let p = 0; p < comp.usedPlanes; p++) {
          const pat = encodeRawPatternPixels(comp.planePatterns[p], profile.width, profile.height);
          lines.push(`${safe}_s${cIdx}_p${p}_pattern:`);
          for (let i = 0; i < pat.length; i += 8) {
            lines.push(`    db ${hexList(pat.slice(i, i + 8))}`);
          }
          lines.push(`${safe}_s${cIdx}_p${p}_color:`);
          for (let y = 0; y < profile.height; y++) {
            const byte = comp.planeColors[p][y];
            const ccFlag = comp.planeCC[p][y] ? 'CC=1 (OR)' : 'CC=0     ';
            const col = comp.planeColorIndices[p][y];
            lines.push(
              `    db $${byte.toString(16).toUpperCase().padStart(2, '0')}  ; Row ${y.toString().padStart(2, ' ')} · ${formatBinaryByte(byte)} · ${ccFlag} · Color ${col}`
            );
          }
          lines.push('');
        }
      });
    }
  } else if (profile.constraintMode === 'sprite_mode2') {
    const pool = spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;

    if (pool) {
      lines.push(`; --- Sprite Pattern Generator Table (${pool.length} patterns) ---`);
      lines.push(`${safe}_pattern_table:`);
      pool.forEach((p, idx) => {
        const pat = encodeRawPatternPixels(p.pixels, profile.width, profile.height);
        lines.push(`; Pattern #${idx}: ${p.name}`);
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`    db ${hexList(pat.slice(i, i + 8))}`);
        }
      });
      lines.push('');
    }

    const visible = layers.filter((l) => l.visible);
    visible.forEach((layer, idx) => {
      if (!pool) {
        const pat = encodeSpritePatternBytes(layer, profile.width, profile.height);
        lines.push(`; --- Plane ${idx}: ${layer.name} (Pattern Table) ---`);
        lines.push(`${safe}_plane${idx}_pattern:`);
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`    db ${hexList(pat.slice(i, i + 8))}`);
        }
        lines.push('');
      }
      const mappedSlot = pool && layer.patternId
        ? pool.findIndex((p) => p.id === layer.patternId)
        : -1;
      lines.push(
        `; --- Plane ${idx}: ${layer.name} (Color Table, bit 6 = CC OR-combine${
          mappedSlot >= 0 ? `, Pattern #${mappedSlot}` : ''
        }) ---`
      );
      lines.push(`${safe}_plane${idx}_color:`);
      for (let y = 0; y < profile.height; y++) {
        const byte = encodeSpriteMode2ColorByte(layer, y);
        const col = (layer.rowColors[y] ?? layer.spriteColor) & 0x0f;
        const ccFlag = layer.rowCC[y] ? 'CC=1 (OR)' : 'CC=0     ';
        lines.push(
          `    db $${byte.toString(16).toUpperCase().padStart(2, '0')}  ; Row ${y.toString().padStart(2, ' ')} · ${formatBinaryByte(byte)} · ${ccFlag} · Color ${col}`
        );
      }
      lines.push('');
    });
  } else if (profile.constraintMode === 'sprite_mode1') {
    const pool = spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;

    if (pool) {
      lines.push(`; --- Sprite Pattern Table (${pool.length} patterns) ---`);
      lines.push(`${safe}_pattern_table:`);
      pool.forEach((p, idx) => {
        const pat = encodeRawPatternPixels(p.pixels, profile.width, profile.height);
        lines.push(`; Pattern #${idx}: ${p.name}`);
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`    db ${hexList(pat.slice(i, i + 8))}`);
        }
      });
      lines.push('');
    } else {
      const visible = layers.filter((l) => l.visible);
      visible.forEach((layer, idx) => {
        const pat = encodeSpritePatternBytes(layer, profile.width, profile.height);
        lines.push(`; --- Plane ${idx}: ${layer.name} (Color ${layer.spriteColor}) ---`);
        lines.push(`${safe}_plane${idx}_pattern:`);
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`    db ${hexList(pat.slice(i, i + 8))}`);
        }
        lines.push(`${safe}_plane${idx}_color: db $${(layer.spriteColor & 0x0f).toString(16).toUpperCase().padStart(2, '0')}`);
        lines.push('');
      });
    }
  } else {
    const { bytes } = buildMSXBinary(profile, layers, rgb333, false, false);
    const previewLimit = Math.min(bytes.length, 4096);
    lines.push(`${safe}_data: ; Total ${bytes.length} bytes`);
    for (let i = 0; i < previewLimit; i += 16) {
      lines.push(`    db ${hexList(bytes.slice(i, i + 16))}`);
    }
    if (bytes.length > previewLimit) {
      lines.push(`; ... (${bytes.length - previewLimit} more bytes — download binary for full dump)`);
    }
    lines.push('');
  }

  if (profile.paletteType === 'v9938_rgb333') {
    if (exportPaletteGroups && exportPaletteGroups.length > 0) {
      exportPaletteGroups.forEach((g) => {
        const palBytes = buildV9938PaletteBytes(g.effectiveRgb333);
        const label =
          exportPaletteGroups!.length === 1
            ? `${safe}_palette`
            : `${safe}_palette_${g.paletteIndex}`;
        lines.push(
          `; V9938 RGB333 Palette #${g.paletteIndex}: ${g.paletteName} (sprites: ${g.patternNames.join(', ')})`
        );
        lines.push(`${label}:`);
        for (let i = 0; i < palBytes.length; i += 8) {
          lines.push(`    db ${hexList(palBytes.slice(i, i + 8))}`);
        }
        lines.push('');
      });
    } else {
      const palBytes = buildV9938PaletteBytes(rgb333);
      lines.push('; V9938 RGB333 Palette (RB byte, G byte pairs)');
      lines.push(`${safe}_palette:`);
      for (let i = 0; i < palBytes.length; i += 8) {
        lines.push(`    db ${hexList(palBytes.slice(i, i + 8))}`);
      }
    }
  }

  return lines.join('\n');
}

export function generateCHeaderExport(
  profile: EditorProfile,
  layers: EditorLayer[],
  rgb333: [number, number, number][],
  labelPrefix = 'asset',
  spritePatterns?: { id: string; name: string; pixels: Uint8Array; paletteId?: string; maxLayers?: number }[],
  selectedPatternIds?: string[],
  topDownOptions?: TopDownExportOptions
): string {
  const safe = labelPrefix.replace(/[^a-zA-Z0-9_]/g, '_').toUpperCase() || 'ASSET';
  const safeLower = safe.toLowerCase();
  const lines: string[] = [
    `/* RasterLab Export — ${profile.name} (${profile.width}x${profile.height}) */`,
    `#pragma once`,
    `#include <stdint.h>`,
    '',
  ];

  const cHex = (arr: Uint8Array | number[]) =>
    Array.from(arr)
      .map((b) => formatHexByte(b))
      .join(', ');

  let exportPaletteGroups: TopDownPaletteGroup[] | null = null;

  if (profile.constraintMode === 'sprite_topdown') {
    const { compiled, patternPaletteIndices, paletteGroups } = prepareTopDownExport(
      profile,
      layers,
      rgb333,
      spritePatterns,
      selectedPatternIds,
      topDownOptions
    );
    exportPaletteGroups = paletteGroups;
    paletteGroups.forEach((g) => {
      if (g.optimization?.changed) {
        const mapping = g.optimization.swaps.map((s) => `${s.from}->${s.to}`).join(', ');
        lines.push(
          `/* Palette #${g.paletteIndex} (${g.paletteName}) reordered: ${g.optimization.beforeTotalPlanes} -> ${g.optimization.afterTotalPlanes} plane(s) (${mapping}) */`
        );
      }
    });
    if (paletteGroups.some((g) => g.optimization?.changed)) lines.push('');
    const failed = compiled.filter((c) => !c.ok);
    if (failed.length > 0) {
      lines.push(
        `/* Export blocked: ${failed.length} sprite(s) exceed their max stacked MSX2 Mode 2 plane limit. */`
      );
    } else {
      compiled.forEach((comp, cIdx) => {
        const pIdx = patternPaletteIndices[cIdx] ?? 0;
        const palName = paletteGroups[pIdx]?.paletteName || 'Default';
        lines.push(
          `/* Sprite #${cIdx}: ${comp.name} (Palette #${pIdx}: ${palName}, ${comp.usedPlanes} Mode 2 plane(s)) */`
        );
        lines.push(`#define ${safe}_S${cIdx}_PALETTE_INDEX ${pIdx}`);
        for (let p = 0; p < comp.usedPlanes; p++) {
          const pat = encodeRawPatternPixels(comp.planePatterns[p], profile.width, profile.height);
          lines.push(`static const uint8_t ${safeLower}_s${cIdx}_p${p}_pattern[${pat.length}] = {`);
          for (let i = 0; i < pat.length; i += 8) {
            lines.push(`    ${cHex(pat.slice(i, i + 8))},`);
          }
          lines.push(`};`);
          lines.push(`static const uint8_t ${safeLower}_s${cIdx}_p${p}_color[${comp.planeColors[p].length}] = {`);
          lines.push(`    ${cHex(comp.planeColors[p])}`);
          lines.push(`};`);
          lines.push('');
        }
      });
    }
  } else if (profile.constraintMode === 'sprite_mode2') {
    const pool = spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;

    if (pool) {
      const perPat = profile.width === 8 && profile.height === 8 ? 8 : Math.ceil(profile.width / 8) * profile.height;
      lines.push(`#define ${safe}_PATTERN_COUNT ${pool.length}`);
      lines.push(`static const uint8_t ${safeLower}_patterns[${pool.length * perPat}] = {`);
      pool.forEach((p, idx) => {
        const pat = encodeRawPatternPixels(p.pixels, profile.width, profile.height);
        lines.push(`    /* Pattern #${idx}: ${p.name} */`);
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`    ${cHex(pat.slice(i, i + 8))},`);
        }
      });
      lines.push(`};`);
      lines.push('');
    }

    const visible = layers.filter((l) => l.visible);
    visible.forEach((layer, idx) => {
      if (!pool) {
        const pat = encodeSpritePatternBytes(layer, profile.width, profile.height);
        lines.push(`/* Plane ${idx}: ${layer.name} */`);
        lines.push(`static const uint8_t ${safeLower}_p${idx}_pattern[${pat.length}] = {`);
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`    ${cHex(pat.slice(i, i + 8))},`);
        }
        lines.push(`};`);
      }
      const col = Array.from({ length: profile.height }, (_, y) => encodeSpriteMode2ColorByte(layer, y));
      lines.push(`static const uint8_t ${safeLower}_p${idx}_color[${col.length}] = {`);
      lines.push(`    ${cHex(col)}`);
      lines.push(`};`);
      lines.push('');
    });
  } else {
    const { bytes } = buildMSXBinary(profile, layers, rgb333, false, false, spritePatterns, selectedPatternIds);
    const limit = Math.min(bytes.length, 4096);
    lines.push(`#define ${safe}_WIDTH ${profile.width}`);
    lines.push(`#define ${safe}_HEIGHT ${profile.height}`);
    lines.push(`static const uint8_t ${safeLower}_data[${bytes.length}] = {`);
    for (let i = 0; i < limit; i += 16) {
      lines.push(`    ${cHex(bytes.slice(i, i + 16))},`);
    }
    if (bytes.length > limit) {
      lines.push(`    /* ... truncated at ${limit} bytes; use binary export for full file */`);
    }
    lines.push(`};`);
  }

  if (profile.paletteType === 'v9938_rgb333') {
    if (exportPaletteGroups && exportPaletteGroups.length > 0) {
      lines.push(`#define ${safe}_PALETTE_COUNT ${exportPaletteGroups.length}`);
      exportPaletteGroups.forEach((g) => {
        const palBytes = buildV9938PaletteBytes(g.effectiveRgb333);
        const name =
          exportPaletteGroups!.length === 1
            ? `${safeLower}_palette`
            : `${safeLower}_palette_${g.paletteIndex}`;
        lines.push(`/* Palette #${g.paletteIndex}: ${g.paletteName} */`);
        lines.push(`static const uint8_t ${name}[32] = {`);
        for (let i = 0; i < palBytes.length; i += 8) {
          lines.push(`    ${cHex(palBytes.slice(i, i + 8))},`);
        }
        lines.push(`};`);
      });
    } else {
      const palBytes = buildV9938PaletteBytes(rgb333);
      lines.push(`static const uint8_t ${safeLower}_palette[32] = {`);
      for (let i = 0; i < palBytes.length; i += 8) {
        lines.push(`    ${cHex(palBytes.slice(i, i + 8))},`);
      }
      lines.push(`};`);
    }
  }

  return lines.join('\n');
}

export function generateBasicDataExport(
  profile: EditorProfile,
  layers: EditorLayer[],
  rgb333: [number, number, number][],
  spritePatterns?: {
    id: string;
    name: string;
    pixels: Uint8Array;
    paletteId?: string;
    maxLayers?: number;
    spriteColor?: number;
    rowColors?: number[];
    rowCC?: boolean[];
  }[],
  selectedPatternIds?: string[],
  topDownOptions?: TopDownExportOptions,
  includeDisplayCode = false,
  palette: string[] = []
): string {
  const lines: string[] = [`10 REM RasterLab - ${profile.name.replace(/×/g, 'x')}`];
  const is8x8 = profile.width === 8 && profile.height === 8;
  const screenSpriteSize = is8x8 ? 0 : 2;
  const patByteCount = is8x8 ? 8 : 32;
  const patStride = is8x8 ? 8 : 32;
  const patMul = is8x8 ? 1 : 4;
  const centerX = Math.floor((256 - profile.width) / 2);
  const centerY = Math.floor((192 - profile.height) / 2);
  const toBasicHex = (vals: number[]) =>
    vals.map((b) => `&H${b.toString(16).toUpperCase().padStart(2, '0')}`).join(',');

  if (profile.constraintMode === 'sprite_topdown') {
    const { compiled, patternPaletteIndices, paletteGroups } = prepareTopDownExport(
      profile,
      layers,
      rgb333,
      spritePatterns,
      selectedPatternIds,
      topDownOptions,
      palette
    );
    const failed = compiled.filter((c) => !c.ok);

    if (includeDisplayCode && failed.length === 0 && compiled.length > 0) {
      const dispatchBase = 600;
      const dataStart = Math.max(1000, Math.ceil((dispatchBase + compiled.length * 10 + 100) / 100) * 100);
      let lineNo = dataStart;

      const dataLines: string[] = [];
      const spriteDataStart: number[] = [];
      const paletteDataStart: number[] = [];

      paletteGroups.forEach((g) => {
        if (g.optimization?.changed) {
          const mapping = g.optimization.swaps.map((s) => `${s.from}->${s.to}`).join(',');
          dataLines.push(
            `${lineNo} REM Palette #${g.paletteIndex} (${g.paletteName}) reordered: ${g.optimization.beforeTotalPlanes}->${g.optimization.afterTotalPlanes} planes (${mapping})`
          );
          lineNo += 10;
        }
      });

      compiled.forEach((comp, cIdx) => {
        const pIdx = patternPaletteIndices[cIdx] ?? 0;
        const palName = paletteGroups[pIdx]?.paletteName || 'Default';
        if (comp.usedPlanes === 0) {
          spriteDataStart.push(lineNo);
          dataLines.push(`${lineNo} REM Sprite #${cIdx} (${comp.name}) empty`);
          lineNo += 10;
          return;
        }
        spriteDataStart.push(lineNo + 10);
        for (let p = 0; p < comp.usedPlanes; p++) {
          dataLines.push(
            `${lineNo} REM Sprite #${cIdx} (${comp.name}) Pal#${pIdx} (${palName}) Plane ${p} Pattern`
          );
          lineNo += 10;
          const pat = Array.from(
            encodeRawPatternPixels(comp.planePatterns[p], profile.width, profile.height)
          );
          for (let i = 0; i < pat.length; i += 8) {
            dataLines.push(`${lineNo} DATA ${toBasicHex(pat.slice(i, i + 8))}`);
            lineNo += 10;
          }
          dataLines.push(`${lineNo} REM Sprite #${cIdx} Plane ${p} Color Table`);
          lineNo += 10;
          const col = Array.from(comp.planeColors[p]);
          for (let i = 0; i < col.length; i += 8) {
            dataLines.push(`${lineNo} DATA ${toBasicHex(col.slice(i, i + 8))}`);
            lineNo += 10;
          }
        }
      });

      paletteGroups.forEach((g) => {
        dataLines.push(`${lineNo} REM Palette #${g.paletteIndex} (${g.paletteName})`);
        lineNo += 10;
        paletteDataStart.push(lineNo);
        const palBytes = Array.from(buildV9938PaletteBytes(g.effectiveRgb333));
        for (let i = 0; i < palBytes.length; i += 8) {
          dataLines.push(`${lineNo} DATA ${toBasicHex(palBytes.slice(i, i + 8))}`);
          lineNo += 10;
        }
      });

      // Emit MSX2 SCREEN 4 MSX-BASIC viewer program
      lines.push(`20 REM SCREEN 4 (Sprite Mode 2) Viewer - SPACE cycles sprites`);
      lines.push(`30 DEFINT A-Z`);
      lines.push(`40 SCREEN 4,${screenSpriteSize}:COLOR 15,0,0:CLS`);
      lines.push(`50 SP=&H3800:SC=&H1C00:SA=&H1E00`);
      lines.push(`60 SX=${centerX}:SY=${centerY}:SN=0:TS=${compiled.length}`);
      lines.push(`70 GOSUB 500`);
      lines.push(`80 IF INKEY$<>" " THEN 80`);
      lines.push(`90 SN=SN+1:IF SN>=TS THEN SN=0`);
      lines.push(`100 GOTO 70`);
      lines.push(`500 REM Show sprite SN`);
      lines.push(`510 VPOKE SA,216:NP=0`);
      lines.push(`520 GOSUB ${dispatchBase}`);
      lines.push(`530 IF NP=0 THEN RETURN`);
      lines.push(`540 FOR P=0 TO NP-1`);
      lines.push(`550 FOR I=0 TO ${patByteCount - 1}:READ B:VPOKE SP+P*${patStride}+I,B:NEXT I`);
      lines.push(`560 FOR I=0 TO ${profile.height - 1}:READ B:VPOKE SC+P*16+I,B:NEXT I`);
      lines.push(`570 VPOKE SA+P*4,SY-1:VPOKE SA+P*4+1,SX`);
      lines.push(`580 VPOKE SA+P*4+2,${patMul === 1 ? 'P' : `P*${patMul}`}:VPOKE SA+P*4+3,0`);
      lines.push(`585 NEXT P`);
      lines.push(`586 IF NP<32 THEN VPOKE SA+NP*4,216`);
      lines.push(`588 RETURN`);
      lines.push(`590 FOR C=0 TO 15:READ A,B:COLOR=(C,A\\16,B AND 7,A AND 15):NEXT C:RETURN`);
      compiled.forEach((comp, cIdx) => {
        const pIdx = patternPaletteIndices[cIdx] ?? 0;
        const palLine = paletteDataStart[pIdx] ?? paletteDataStart[0];
        const sprLine = spriteDataStart[cIdx];
        const dLine = dispatchBase + cIdx * 10;
        lines.push(
          `${dLine} IF SN=${cIdx} THEN RESTORE ${palLine}:GOSUB 590:RESTORE ${sprLine}:NP=${comp.usedPlanes}:RETURN`
        );
      });
      lines.push(`${dispatchBase + compiled.length * 10} RETURN`);
      lines.push(...dataLines);
      return lines.join('\n');
    }

    let lineNo = 100;
    paletteGroups.forEach((g) => {
      if (g.optimization?.changed) {
        const mapping = g.optimization.swaps.map((s) => `${s.from}->${s.to}`).join(',');
        lines.push(
          `${lineNo} REM Palette #${g.paletteIndex} (${g.paletteName}) reordered: ${g.optimization.beforeTotalPlanes}->${g.optimization.afterTotalPlanes} planes (${mapping})`
        );
        lineNo += 10;
      }
    });
    if (failed.length > 0) {
      lines.push(
        `${lineNo} REM Export blocked: ${failed.length} sprite(s) exceed their max stacked MSX2 Mode 2 plane limit`
      );
    } else {
      compiled.forEach((comp, cIdx) => {
        const pIdx = patternPaletteIndices[cIdx] ?? 0;
        const palName = paletteGroups[pIdx]?.paletteName || 'Default';
        for (let p = 0; p < comp.usedPlanes; p++) {
          lines.push(
            `${lineNo} REM Sprite #${cIdx} (${comp.name}) Pal#${pIdx} (${palName}) Plane ${p} Pattern`
          );
          lineNo += 10;
          const pat = encodeRawPatternPixels(comp.planePatterns[p], profile.width, profile.height);
          for (let i = 0; i < pat.length; i += 8) {
            lines.push(`${lineNo} DATA ${toBasicHex(Array.from(pat.slice(i, i + 8)))}`);
            lineNo += 10;
          }
          lines.push(`${lineNo} REM Sprite #${cIdx} Plane ${p} Color Table`);
          lineNo += 10;
          const col = Array.from(comp.planeColors[p]);
          for (let i = 0; i < col.length; i += 8) {
            lines.push(`${lineNo} DATA ${toBasicHex(col.slice(i, i + 8))}`);
            lineNo += 10;
          }
        }
      });
      if (profile.paletteType === 'v9938_rgb333') {
        paletteGroups.forEach((g) => {
          lines.push(`${lineNo} REM Palette #${g.paletteIndex} (${g.paletteName})`);
          lineNo += 10;
          const palBytes = buildV9938PaletteBytes(g.effectiveRgb333);
          for (let i = 0; i < palBytes.length; i += 8) {
            lines.push(`${lineNo} DATA ${toBasicHex(Array.from(palBytes.slice(i, i + 8)))}`);
            lineNo += 10;
          }
        });
      }
    }
  } else if (profile.constraintMode === 'sprite_mode2' || profile.constraintMode === 'sprite_mode1') {
    const pool = spritePatterns && spritePatterns.length > 0
      ? selectedPatternIds
        ? spritePatterns.filter((p) => selectedPatternIds.includes(p.id))
        : spritePatterns
      : null;

    if (includeDisplayCode) {
      const visible = layers.filter((l) => l.visible);
      const entries: { name: string; patBytes: Uint8Array; colBytes: number[] }[] = [];

      if (pool && pool.length > 0) {
        pool.forEach((p, idx) => {
          const baseColor = (p.spriteColor ?? 15) & 0x0f;
          const colBytes =
            profile.constraintMode === 'sprite_mode2'
              ? Array.from({ length: profile.height }, (_, y) =>
                  ((p.rowCC?.[y] ? 0x40 : 0) | ((p.rowColors?.[y] ?? baseColor) & 0x0f))
                )
              : Array.from({ length: profile.height }, () => baseColor);
          entries.push({
            name: p.name || `Pattern #${idx}`,
            patBytes: encodeRawPatternPixels(p.pixels, profile.width, profile.height),
            colBytes,
          });
        });
      } else {
        visible.forEach((layer, idx) => {
          const colBytes =
            profile.constraintMode === 'sprite_mode2'
              ? Array.from({ length: profile.height }, (_, y) => encodeSpriteMode2ColorByte(layer, y))
              : Array.from({ length: profile.height }, () => layer.spriteColor & 0x0f);
          entries.push({
            name: layer.name || `Layer ${idx}`,
            patBytes: encodeSpritePatternBytes(layer, profile.width, profile.height),
            colBytes,
          });
        });
      }

      if (entries.length > 0) {
        const dispatchBase = 600;
        const dataStart = Math.max(1000, Math.ceil((dispatchBase + entries.length * 10 + 100) / 100) * 100);
        let lineNo = dataStart;
        const dataLines: string[] = [];
        const entryStartLines: number[] = [];

        entries.forEach((ent, idx) => {
          dataLines.push(`${lineNo} REM Sprite #${idx} (${ent.name}) Pattern`);
          lineNo += 10;
          entryStartLines.push(lineNo);
          const pat = Array.from(ent.patBytes);
          for (let i = 0; i < pat.length; i += 8) {
            dataLines.push(`${lineNo} DATA ${toBasicHex(pat.slice(i, i + 8))}`);
            lineNo += 10;
          }
          dataLines.push(`${lineNo} REM Sprite #${idx} Color Table`);
          lineNo += 10;
          for (let i = 0; i < ent.colBytes.length; i += 8) {
            dataLines.push(`${lineNo} DATA ${toBasicHex(ent.colBytes.slice(i, i + 8))}`);
            lineNo += 10;
          }
        });

        let palStartLine: number | null = null;
        if (profile.paletteType === 'v9938_rgb333') {
          dataLines.push(`${lineNo} REM V9938 RGB333 Palette`);
          lineNo += 10;
          palStartLine = lineNo;
          const palBytes = Array.from(buildV9938PaletteBytes(rgb333));
          for (let i = 0; i < palBytes.length; i += 8) {
            dataLines.push(`${lineNo} DATA ${toBasicHex(palBytes.slice(i, i + 8))}`);
            lineNo += 10;
          }
        }

        lines.push(`20 REM SCREEN 4 (Sprite Mode 2) Viewer - SPACE cycles sprites`);
        lines.push(`30 DEFINT A-Z`);
        lines.push(`40 SCREEN 4,${screenSpriteSize}:COLOR 15,0,0:CLS`);
        lines.push(`50 SP=&H3800:SC=&H1C00:SA=&H1E00`);
        if (palStartLine !== null) {
          lines.push(`55 RESTORE ${palStartLine}:FOR C=0 TO 15:READ A,B:COLOR=(C,A\\16,B AND 7,A AND 15):NEXT C`);
        }
        lines.push(`60 SX=${centerX}:SY=${centerY}:SN=0:TS=${entries.length}`);
        lines.push(`70 GOSUB 500`);
        lines.push(`80 IF INKEY$<>" " THEN 80`);
        lines.push(`90 SN=SN+1:IF SN>=TS THEN SN=0`);
        lines.push(`100 GOTO 70`);
        lines.push(`500 REM Show sprite SN`);
        lines.push(`510 VPOKE SA,216`);
        lines.push(`520 GOSUB ${dispatchBase}`);
        lines.push(`530 FOR I=0 TO ${patByteCount - 1}:READ B:VPOKE SP+I,B:NEXT I`);
        lines.push(`540 FOR I=0 TO ${profile.height - 1}:READ B:VPOKE SC+I,B:NEXT I`);
        lines.push(`550 VPOKE SA,SY-1:VPOKE SA+1,SX:VPOKE SA+2,0:VPOKE SA+3,0`);
        lines.push(`560 VPOKE SA+4,216:RETURN`);
        entries.forEach((_, idx) => {
          lines.push(`${dispatchBase + idx * 10} IF SN=${idx} THEN RESTORE ${entryStartLines[idx]}:RETURN`);
        });
        lines.push(`${dispatchBase + entries.length * 10} RETURN`);
        lines.push(...dataLines);
        return lines.join('\n');
      }
    }

    let lineNo = 100;
    if (pool) {
      lines.push(`${lineNo} REM Pattern Pool (${pool.length} patterns)`);
      lineNo += 10;
      pool.forEach((p, idx) => {
        const pat = encodeRawPatternPixels(p.pixels, profile.width, profile.height);
        lines.push(`${lineNo} REM Pattern #${idx} (${p.name})`);
        lineNo += 10;
        for (let i = 0; i < pat.length; i += 8) {
          lines.push(`${lineNo} DATA ${toBasicHex(Array.from(pat.slice(i, i + 8)))}`);
          lineNo += 10;
        }
      });
    }

    if (profile.constraintMode === 'sprite_mode2') {
      const visible = layers.filter((l) => l.visible);
      visible.forEach((layer, idx) => {
        if (!pool) {
          const pat = encodeSpritePatternBytes(layer, profile.width, profile.height);
          lines.push(`${lineNo} REM Plane ${idx} Pattern (${layer.name})`);
          lineNo += 10;
          for (let i = 0; i < pat.length; i += 8) {
            lines.push(`${lineNo} DATA ${toBasicHex(Array.from(pat.slice(i, i + 8)))}`);
            lineNo += 10;
          }
        }
        const col = Array.from({ length: profile.height }, (_, y) => encodeSpriteMode2ColorByte(layer, y));
        lines.push(`${lineNo} REM Plane ${idx} Color Table (with CC OR bit 6)`);
        lineNo += 10;
        for (let i = 0; i < col.length; i += 8) {
          lines.push(`${lineNo} DATA ${toBasicHex(col.slice(i, i + 8))}`);
          lineNo += 10;
        }
      });
    }
  } else {
    let lineNo = 100;
    const { bytes } = buildMSXBinary(profile, layers, rgb333, false, false);
    const limit = Math.min(bytes.length, 512);
    for (let i = 0; i < limit; i += 16) {
      const vals = Array.from(bytes.slice(i, i + 16)).map((b) => b.toString(10));
      lines.push(`${lineNo} DATA ${vals.join(',')}`);
      lineNo += 10;
    }
    if (bytes.length > limit) {
      lines.push(`${lineNo} REM Truncated preview (${bytes.length} total bytes)`);
    }
  }
  return lines.join('\n');
}

export function generateGplPalette(name: string, palette: string[]): string {
  const lines = [
    'GIMP Palette',
    `Name: ${name}`,
    'Columns: 8',
    '#',
  ];
  palette.forEach((hex, idx) => {
    const [r, g, b] = hexToRgb(hex);
    lines.push(
      `${r.toString().padStart(3, ' ')} ${g.toString().padStart(3, ' ')} ${b.toString().padStart(3, ' ')}\tIndex ${idx} (${hex})`
    );
  });
  return lines.join('\n');
}

/**
 * Renders the composed image to a PNG Blob at integer nearest-neighbor scale.
 */
export async function exportPngBlob(
  profile: EditorProfile,
  layers: EditorLayer[],
  palette: string[],
  scale: number,
  transparentZero: boolean,
  applyAspectRatio: boolean
): Promise<Blob> {
  const composed = compositeLayers(layers, profile.width, profile.height, profile.constraintMode);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = profile.width;
  srcCanvas.height = profile.height;
  const srcCtx = srcCanvas.getContext('2d')!;
  const imgData = renderIndexedToRgba(composed, profile.width, profile.height, palette, transparentZero);
  srcCtx.putImageData(imgData, 0, 0);

  const aspectY = applyAspectRatio && profile.pixelAspectRatio < 1 ? 2 : 1;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = profile.width * scale;
  outCanvas.height = profile.height * scale * aspectY;
  const outCtx = outCanvas.getContext('2d')!;
  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);

  return new Promise((resolve, reject) => {
    outCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG'));
    }, 'image/png');
  });
}

export type DitherMode =
  | 'none'
  | 'bayer2'
  | 'bayer4'
  | 'bayer8'
  | 'ordered-cluster4'
  | 'checkerboard'
  | 'floyd-steinberg'
  | 'atkinson';

export const DITHER_MODE_OPTIONS: { id: DitherMode; label: string; group: 'none' | 'ordered' | 'diffusion' }[] = [
  { id: 'none', label: 'None (Nearest)', group: 'none' },
  { id: 'bayer2', label: 'Ordered: Bayer 2×2', group: 'ordered' },
  { id: 'bayer4', label: 'Ordered: Bayer 4×4', group: 'ordered' },
  { id: 'bayer8', label: 'Ordered: Bayer 8×8', group: 'ordered' },
  { id: 'ordered-cluster4', label: 'Ordered: Clustered Dot 4×4', group: 'ordered' },
  { id: 'checkerboard', label: 'Ordered: Checkerboard', group: 'ordered' },
  { id: 'floyd-steinberg', label: 'Error Diffusion: Floyd–Steinberg', group: 'diffusion' },
  { id: 'atkinson', label: 'Error Diffusion: Atkinson', group: 'diffusion' },
];

function resolveDitherMode(dither: DitherMode | boolean): DitherMode {
  if (typeof dither === 'boolean') return dither ? 'bayer4' : 'none';
  return dither;
}

function quantizeImageDataToIndexed(
  data: Uint8ClampedArray,
  targetW: number,
  targetH: number,
  palette: string[],
  dither: DitherMode | boolean,
  skipZero: boolean,
  strength = 1
): Uint8Array {
  const mode = resolveDitherMode(dither);
  const s = Math.max(0, Math.min(2, strength));
  const out = new Uint8Array(targetW * targetH);
  const baseSpread = palette.length >= 256 ? 18 : 34;
  const spread = baseSpread * s;

  if (mode === 'floyd-steinberg' || mode === 'atkinson') {
    const buf = new Float32Array(targetW * targetH * 3);
    const opaque = new Uint8Array(targetW * targetH);
    const palRgb = palette.map((hex) => hexToRgb(hex));

    for (let i = 0; i < targetW * targetH; i++) {
      const p = i * 4;
      opaque[i] = skipZero && data[p + 3] < 64 ? 0 : 1;
      buf[i * 3] = data[p];
      buf[i * 3 + 1] = data[p + 1];
      buf[i * 3 + 2] = data[p + 2];
    }

    const distribute = (nx: number, ny: number, er: number, eg: number, eb: number, weight: number) => {
      if (nx < 0 || nx >= targetW || ny < 0 || ny >= targetH) return;
      const ni = ny * targetW + nx;
      if (!opaque[ni]) return;
      buf[ni * 3] += er * weight;
      buf[ni * 3 + 1] += eg * weight;
      buf[ni * 3 + 2] += eb * weight;
    };

    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        const idx = y * targetW + x;
        if (!opaque[idx]) {
          out[idx] = 0;
          continue;
        }
        const r = Math.max(0, Math.min(255, buf[idx * 3]));
        const g = Math.max(0, Math.min(255, buf[idx * 3 + 1]));
        const b = Math.max(0, Math.min(255, buf[idx * 3 + 2]));
        const palIdx = findNearestPaletteIndex(r, g, b, palette, skipZero);
        out[idx] = palIdx;
        if (s === 0) continue;

        const [pr, pg, pb] = palRgb[palIdx] || [0, 0, 0];
        const er = (r - pr) * s;
        const eg = (g - pg) * s;
        const eb = (b - pb) * s;

        if (mode === 'floyd-steinberg') {
          distribute(x + 1, y, er, eg, eb, 7 / 16);
          distribute(x - 1, y + 1, er, eg, eb, 3 / 16);
          distribute(x, y + 1, er, eg, eb, 5 / 16);
          distribute(x + 1, y + 1, er, eg, eb, 1 / 16);
        } else {
          const w = 1 / 8;
          distribute(x + 1, y, er, eg, eb, w);
          distribute(x + 2, y, er, eg, eb, w);
          distribute(x - 1, y + 1, er, eg, eb, w);
          distribute(x, y + 1, er, eg, eb, w);
          distribute(x + 1, y + 1, er, eg, eb, w);
          distribute(x, y + 2, er, eg, eb, w);
        }
      }
    }
    return out;
  }

  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const p = (y * targetW + x) * 4;
      const a = data[p + 3];
      if (skipZero && a < 64) {
        out[y * targetW + x] = 0;
        continue;
      }
      let r = data[p];
      let g = data[p + 1];
      let b = data[p + 2];
      let threshold = 0;

      if (mode === 'bayer2' && spread > 0) {
        threshold = (BAYER_2X2[y & 1][x & 1] / 4 - 0.5) * spread;
      } else if (mode === 'bayer4' && spread > 0) {
        threshold = (BAYER_4X4[y & 3][x & 3] / 16 - 0.5) * spread;
      } else if (mode === 'bayer8' && spread > 0) {
        threshold = (BAYER_8X8[y & 7][x & 7] / 64 - 0.5) * spread;
      } else if (mode === 'ordered-cluster4' && spread > 0) {
        threshold = (CLUSTER_4X4[y & 3][x & 3] / 16 - 0.5) * spread;
      } else if (mode === 'checkerboard' && spread > 0) {
        threshold = ((x + y) & 1 ? 0.5 : -0.5) * spread * 0.65;
      }

      if (threshold !== 0) {
        r = Math.max(0, Math.min(255, r + threshold));
        g = Math.max(0, Math.min(255, g + threshold));
        b = Math.max(0, Math.min(255, b + threshold));
      }
      out[y * targetW + x] = findNearestPaletteIndex(r, g, b, palette, skipZero);
    }
  }
  return out;
}

/**
 * Quantizes an uploaded HTMLImageElement onto the active profile resolution & palette.
 */
export function quantizeImageToPixels(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  palette: string[],
  dither: DitherMode | boolean,
  skipZero: boolean,
  ditherStrength = 1
): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);

  // Fit-contain with crisp centering
  const scale = Math.min(targetW / img.width, targetH / img.height);
  const dw = Math.max(1, Math.round(img.width * scale));
  const dh = Math.max(1, Math.round(img.height * scale));
  const dx = Math.floor((targetW - dw) / 2);
  const dy = Math.floor((targetH - dh) / 2);
  ctx.drawImage(img, dx, dy, dw, dh);

  const data = ctx.getImageData(0, 0, targetW, targetH).data;
  return quantizeImageDataToIndexed(data, targetW, targetH, palette, dither, skipZero, ditherStrength);
}

/**
 * Extracts and quantizes a crisp 1:1 pixel region (srcX, srcY, targetW x targetH) from an image.
 * Used by the Top-Down 16x16 sprite chunk importer.
 */
export function quantizeImageRegionToPixels(
  img: HTMLImageElement,
  srcX: number,
  srcY: number,
  targetW: number,
  targetH: number,
  palette: string[],
  dither: DitherMode | boolean,
  skipZero: boolean,
  ditherStrength = 1
): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  if (skipZero) {
    ctx.clearRect(0, 0, targetW, targetH);
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, targetW, targetH);
  }

  const sx = Math.max(0, srcX);
  const sy = Math.max(0, srcY);
  const dx = sx - srcX;
  const dy = sy - srcY;
  const sw = Math.min(targetW - dx, img.width - sx);
  const sh = Math.min(targetH - dy, img.height - sy);
  if (sw > 0 && sh > 0) {
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, sw, sh);
  }

  const data = ctx.getImageData(0, 0, targetW, targetH).data;
  return quantizeImageDataToIndexed(data, targetW, targetH, palette, dither, skipZero, ditherStrength);
}

/**
 * Detects which chunk grid cells (keyed as "col,row") contain at least one non-transparent pixel.
 */
export function detectNonEmptyChunks(
  img: HTMLImageElement,
  chunkW: number,
  chunkH: number,
  offsetX: number,
  offsetY: number
): string[] {
  const cols = Math.max(1, Math.ceil(Math.max(0, img.width - offsetX) / chunkW));
  const rows = Math.max(1, Math.ceil(Math.max(0, img.height - offsetY) / chunkH));
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height).data;

  const nonEmpty: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const startX = offsetX + c * chunkW;
      const startY = offsetY + r * chunkH;
      let found = false;
      for (let y = startY; y < Math.min(img.height, startY + chunkH) && !found; y++) {
        if (y < 0) continue;
        for (let x = startX; x < Math.min(img.width, startX + chunkW); x++) {
          if (x < 0) continue;
          const a = data[(y * img.width + x) * 4 + 3];
          if (a >= 64) {
            found = true;
            break;
          }
        }
      }
      if (found) nonEmpty.push(`${c},${r}`);
    }
  }
  return nonEmpty;
}

