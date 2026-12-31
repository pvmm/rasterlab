import type { PalettePreset, PaletteType } from '../types/editor';

/**
 * Convert V9938 3-bit RGB channel (0..7) to 8-bit RGB (0..255)
 * Uses exact linear scaling: Math.round((v * 255) / 7)
 */
export function rgb3BitTo8Bit(v: number): number {
  const clamped = Math.max(0, Math.min(7, Math.round(v)));
  return Math.round((clamped * 255) / 7);
}

export function rgb2BitTo8Bit(v: number): number {
  const clamped = Math.max(0, Math.min(3, Math.round(v)));
  return Math.round((clamped * 255) / 3);
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return [r, g, b];
  }
  const num = parseInt(clean.slice(0, 6), 16) || 0;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgb333ToHex(r3: number, g3: number, b3: number): string {
  return rgbToHex(rgb3BitTo8Bit(r3), rgb3BitTo8Bit(g3), rgb3BitTo8Bit(b3));
}

export function hexToRgb333(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [Math.round((r * 7) / 255), Math.round((g * 7) / 255), Math.round((b * 7) / 255)];
}

/**
 * V9938 SCREEN 8 authentic 256-color GRB 3:3:2 encoding:
 * Bit layout: G2 G1 G0 R2 R1 R0 B1 B0
 */
export function grb332IndexToRgb(index: number): [number, number, number] {
  const byte = index & 0xff;
  const g3 = (byte >> 5) & 0x07;
  const r3 = (byte >> 2) & 0x07;
  const b2 = byte & 0x03;
  return [rgb3BitTo8Bit(r3), rgb3BitTo8Bit(g3), rgb2BitTo8Bit(b2)];
}

export function grb332IndexToLevels(index: number): { g: number; r: number; b: number } {
  const byte = index & 0xff;
  return {
    g: (byte >> 5) & 0x07,
    r: (byte >> 2) & 0x07,
    b: byte & 0x03,
  };
}

export function levelsToGrb332Index(r: number, g: number, b: number): number {
  return ((g & 0x07) << 5) | ((r & 0x07) << 2) | (b & 0x03);
}

export function generateScreen8Palette(): string[] {
  const colors: string[] = [];
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = grb332IndexToRgb(i);
    colors.push(rgbToHex(r, g, b));
  }
  return colors;
}

export function findNearestPaletteIndex(
  r: number,
  g: number,
  b: number,
  palette: string[],
  skipIndex0 = false
): number {
  let bestIndex = skipIndex0 ? 1 : 0;
  let bestDist = Infinity;
  const start = skipIndex0 && palette.length > 1 ? 1 : 0;
  for (let i = start; i < palette.length; i++) {
    const [pr, pg, pb] = hexToRgb(palette[i]);
    // Perceptually weighted Euclidean RGB distance
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    const dist = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }
  return bestIndex;
}

export function formatHexByte(val: number): string {
  return `0x${(val & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function formatBinaryByte(val: number, bits = 8): string {
  return (val & ((1 << bits) - 1)).toString(2).padStart(bits, '0');
}

export function formatV9938PaletteBytes(r3: number, g3: number, b3: number): [number, number] {
  // V9938 palette register pair: byte 0 = 0 R2 R1 R0 0 B2 B1 B0, byte 1 = 0 0 0 0 0 G2 G1 G0
  const rb = ((r3 & 7) << 4) | (b3 & 7);
  const g = g3 & 7;
  return [rb, g];
}

// Authentic TMS9918A (MSX1) fixed 16-color palette
export const TMS9918A_COLORS: string[] = [
  '#000000', // 0: Transparent
  '#000000', // 1: Black
  '#21C842', // 2: Medium Green
  '#5EDC78', // 3: Light Green
  '#5455ED', // 4: Dark Blue
  '#7D76FC', // 5: Light Blue
  '#D4524D', // 6: Dark Red
  '#42EBF5', // 7: Cyan
  '#FC5554', // 8: Medium Red
  '#FF7978', // 9: Light Red
  '#D4C154', // 10: Dark Yellow
  '#E6CE80', // 11: Light Yellow
  '#21B03B', // 12: Dark Green
  '#C95BBA', // 13: Magenta
  '#CCCCCC', // 14: Gray
  '#FFFFFF', // 15: White
];

// Authentic MSX2 V9938 default power-on 16-color RGB333 palette
export const V9938_DEFAULT_RGB333: [number, number, number][] = [
  [0, 0, 0], // 0: Transparent
  [0, 0, 0], // 1: Black
  [1, 6, 1], // 2: Medium Green
  [3, 7, 3], // 3: Light Green
  [1, 1, 7], // 4: Dark Blue
  [2, 3, 7], // 5: Light Blue
  [5, 1, 1], // 6: Dark Red
  [2, 6, 7], // 7: Cyan
  [7, 1, 1], // 8: Medium Red
  [7, 3, 3], // 9: Light Red
  [6, 6, 1], // 10: Dark Yellow
  [6, 6, 4], // 11: Light Yellow
  [1, 4, 1], // 12: Dark Green
  [6, 2, 5], // 13: Magenta
  [5, 5, 5], // 14: Gray
  [7, 7, 7], // 15: White
];

// Curated MSX2 OR-friendly Sprite Mode 2 palette (designed so bit pairs blend naturally!)
// Note: 0=Transparent, 1=Outline Dark, 2=Deep Cobalt, 4=Crimson, 6=(2|4) Royal Violet,
// 8=Warm Amber/Gold, 10=(2|8) Teal/Mint, 12=(4|8) Fiery Orange, 14=(2|4|8) Bright Cream, etc.
export const SPRITE_OR_DEMO_RGB333: [number, number, number][] = [
  [0, 0, 0], // 0: Transparent
  [0, 0, 1], // 1: Midnight Outline
  [1, 2, 6], // 2: Cobalt Blue
  [2, 4, 7], // 3: Sky Blue
  [6, 1, 1], // 4: Crimson Red
  [7, 3, 2], // 5: Coral Highlight
  [5, 2, 6], // 6: Violet (2 | 4)
  [7, 4, 7], // 7: Orchid (3 | 4 / 5 | 2)
  [7, 5, 0], // 8: Amber Gold
  [7, 6, 2], // 9: Sun Yellow
  [1, 6, 4], // 10: Seafoam Green (2 | 8)
  [3, 7, 5], // 11: Bright Aqua
  [7, 3, 0], // 12: Signal Orange (4 | 8)
  [4, 4, 5], // 13: Steel Slate
  [7, 7, 4], // 14: Warm Cream (2 | 4 | 8)
  [7, 7, 7], // 15: Pure White
];

// Classic warm arcade 16-color V9938 palette for SCREEN 5 / SCREEN 4 scenes
export const ARCADE_WARM_RGB333: [number, number, number][] = [
  [0, 0, 0], // 0: Deep Void
  [1, 1, 2], // 1: Night Indigo
  [2, 1, 3], // 2: Dusk Plum
  [4, 2, 3], // 3: Twilight Mauve
  [6, 2, 2], // 4: Sunset Crimson
  [7, 4, 1], // 5: Amber Glow
  [7, 6, 2], // 6: Solar Gold
  [7, 7, 5], // 7: Horizon Ivory
  [1, 2, 4], // 8: Deep Sea
  [1, 4, 5], // 9: Teal Wave
  [2, 6, 5], // 10: Sea Crest
  [1, 3, 1], // 11: Pine Shadow
  [2, 5, 2], // 12: Moss Green
  [4, 3, 2], // 13: Terracotta
  [4, 4, 5], // 14: Cool Slate
  [6, 6, 7], // 15: Starlight
];

// Crisp sci-fi dungeon / mecha V9938 palette
export const MECHA_SLATE_RGB333: [number, number, number][] = [
  [0, 0, 0],
  [1, 1, 1],
  [2, 2, 3],
  [3, 3, 4],
  [4, 5, 5],
  [6, 6, 7],
  [7, 7, 7],
  [0, 3, 5],
  [1, 5, 7],
  [3, 7, 7],
  [5, 1, 1],
  [7, 2, 1],
  [7, 5, 1],
  [1, 4, 2],
  [3, 6, 2],
  [4, 2, 5],
];

// SCREEN 6 4-color V9938 palette
export const SCREEN6_DEFAULT_RGB333: [number, number, number][] = [
  [0, 0, 1], // 0: Deep ink
  [2, 4, 5], // 1: Mid cyan-slate
  [6, 4, 1], // 2: Warm amber
  [7, 7, 6], // 3: Paper highlight
];

export const BUILT_IN_PALETTES: PalettePreset[] = [
  {
    id: 'sprite-or-v9938',
    name: 'V9938 Sprite OR 16',
    type: 'v9938_rgb333',
    rgb333: SPRITE_OR_DEMO_RGB333,
    colors: SPRITE_OR_DEMO_RGB333.map(([r, g, b]) => rgb333ToHex(r, g, b)),
  },
  {
    id: 'v9938-default',
    name: 'MSX2 V9938 Default',
    type: 'v9938_rgb333',
    rgb333: V9938_DEFAULT_RGB333,
    colors: V9938_DEFAULT_RGB333.map(([r, g, b]) => rgb333ToHex(r, g, b)),
    readOnly: true,
  },
  {
    id: 'tms9918a',
    name: 'MSX1 TMS9918A Fixed',
    type: 'msx1_fixed',
    colors: TMS9918A_COLORS,
    rgb333: TMS9918A_COLORS.map((hex) => hexToRgb333(hex)),
    readOnly: true,
  },
  {
    id: 'arcade-warm',
    name: 'Horizon Sunset 16',
    type: 'v9938_rgb333',
    rgb333: ARCADE_WARM_RGB333,
    colors: ARCADE_WARM_RGB333.map(([r, g, b]) => rgb333ToHex(r, g, b)),
  },
  {
    id: 'mecha-slate',
    name: 'Mecha Steel 16',
    type: 'v9938_rgb333',
    rgb333: MECHA_SLATE_RGB333,
    colors: MECHA_SLATE_RGB333.map(([r, g, b]) => rgb333ToHex(r, g, b)),
  },
  {
    id: 'screen6-4',
    name: 'Screen 6 Four-Tone',
    type: 'v9938_rgb333',
    rgb333: SCREEN6_DEFAULT_RGB333,
    colors: SCREEN6_DEFAULT_RGB333.map(([r, g, b]) => rgb333ToHex(r, g, b)),
  },
  {
    id: 'grayscale-16',
    name: 'Studio Grayscale 16',
    type: 'v9938_rgb333',
    rgb333: Array.from({ length: 16 }, (_, i) => {
      const v = Math.round((i * 7) / 15);
      return [v, v, v] as [number, number, number];
    }),
    colors: Array.from({ length: 16 }, (_, i) => {
      const v = Math.round((i * 255) / 15);
      return rgbToHex(v, v, v);
    }),
  },
  {
    id: 'msx2-screen8-grb332',
    name: 'V9938 SCREEN 8 (GRB332)',
    type: 'msx2_rgb332',
    colors: generateScreen8Palette(),
    rgb333: generateScreen8Palette().map((hex) => hexToRgb333(hex)),
    readOnly: true,
  },
];

export function getPaletteById(id: string, customPalettes: PalettePreset[] = []): PalettePreset {
  return (
    BUILT_IN_PALETTES.find((p) => p.id === id) ||
    customPalettes.find((p) => p.id === id) ||
    BUILT_IN_PALETTES[1]
  );
}

/**
 * Assigns a stable, unique 1-based number to every palette preset.
 * Built-in presets keep fixed positions; custom palettes are ordered oldest-first
 * (since new custom palettes are prepended) so existing numbers stay unchanged.
 */
export function buildPalettePresetNumberMap(customPalettes: PalettePreset[] = []): Map<string, number> {
  const map = new Map<string, number>();
  let nextNum = 1;
  for (const p of BUILT_IN_PALETTES) {
    if (!map.has(p.id)) {
      map.set(p.id, nextNum++);
    }
  }
  for (let i = customPalettes.length - 1; i >= 0; i--) {
    const p = customPalettes[i];
    if (!map.has(p.id)) {
      map.set(p.id, nextNum++);
    }
  }
  return map;
}

export function getPalettePresetNumber(id: string, customPalettes: PalettePreset[] = []): number {
  const map = buildPalettePresetNumberMap(customPalettes);
  return map.get(id) ?? 1;
}

export function resizePaletteForProfile(
  palette: PalettePreset,
  maxColors: 4 | 16 | 256,
  paletteType: PaletteType
): { colors: string[]; rgb333: [number, number, number][] } {
  if (paletteType === 'msx2_rgb332' || maxColors === 256) {
    const colors = generateScreen8Palette();
    return { colors, rgb333: colors.map((h) => hexToRgb333(h)) };
  }
  const srcColors = palette.colors;
  const srcRgb333 = palette.rgb333 || srcColors.map((h) => hexToRgb333(h));
  const colors: string[] = [];
  const rgb333: [number, number, number][] = [];
  for (let i = 0; i < maxColors; i++) {
    if (i < srcColors.length) {
      if (paletteType === 'v9938_rgb333') {
        const tri = srcRgb333[i];
        rgb333.push([tri[0], tri[1], tri[2]]);
        colors.push(rgb333ToHex(tri[0], tri[1], tri[2]));
      } else {
        colors.push(srcColors[i].toUpperCase());
        rgb333.push(hexToRgb333(srcColors[i]));
      }
    } else {
      colors.push('#000000');
      rgb333.push([0, 0, 0]);
    }
  }
  return { colors, rgb333 };
}
