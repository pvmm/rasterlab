export type ProfileCategory = 'bitmap' | 'tilemap' | 'sprite';

export type ConstraintMode = 'bitmap' | 'tilemap_8x1' | 'sprite_mode1' | 'sprite_mode2' | 'sprite_topdown';

export type PaletteType = 'msx1_fixed' | 'v9938_rgb333' | 'msx2_rgb332' | 'custom_rgb888';

export type HardwareTag = 'MSX1' | 'MSX2' | 'Custom';

export interface EditorProfile {
  id: string;
  name: string;
  shortName: string;
  description: string;
  category: ProfileCategory;
  hardware: HardwareTag;
  width: number;
  height: number;
  maxColors: 4 | 16 | 256;
  paletteType: PaletteType;
  constraintMode: ConstraintMode;
  pixelAspectRatio: number; // 1 = square, 2 = wide CRT pixels (512x212)
  fileExtension: string;
  vramNote: string;
  isBuiltIn?: boolean;
  defaultPaletteId: string;
}

export interface PalettePreset {
  id: string;
  name: string;
  type: PaletteType;
  colors: string[]; // #RRGGBB uppercase hex strings
  rgb333?: [number, number, number][]; // optional exact 0-7 triplets
  isCustom?: boolean;
  readOnly?: boolean;
}

export interface EditorLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  // Optional link into the shared Sprite Pattern Table pool (used in sprite profiles)
  patternId?: string;
  // Pixel buffer: width * height Uint8Array storing palette index (0 = transparent in sprites)
  pixels: Uint8Array;
  // MSX1 Sprite Mode 1: single foreground color index (1..15) for the plane
  spriteColor: number;
  // MSX2 Sprite Mode 2: per-row color index (0..15) and CC (bit 6, OR-combination) flag
  rowColors: number[];
  rowCC: boolean[];
  // MSX2 Sprite Mode 2: optional EC (Early Clock bit 7) and IC (bit 5) per row or plane
  earlyClock: boolean;
  ignoreCollision: boolean;
}

export interface SpritePattern {
  id: string;
  name: string;
  pixels: Uint8Array; // width * height (0/1 bitmask for Mode 1/2, or 0..15 color index for Top-Down)
  spriteColor: number; // MSX1 single color / MSX2 default color (1..15)
  rowColors: number[]; // MSX2 per-row color index (0..15), length = height
  rowCC: boolean[]; // MSX2 per-row CC bit (OR-combination), length = height
  paletteId?: string; // Top-Down sprite mode: remembered palette preset ID for this pattern
  maxLayers?: number; // Top-Down sprite mode: max stacked MSX2 Mode 2 layers (1..4, default 4)
}

export interface SpriteFrame {
  id: string;
  name: string;
  layers: EditorLayer[]; // Each layer references a patternId from the shared pool
}

export const MSX2_SPRITE_PATTERN_LIMIT = 64;
export const MSX2_SPRITE_MAX_PLANES = 4;

export type ToolId =
  | 'pencil'
  | 'eraser'
  | 'fill'
  | 'line'
  | 'rect'
  | 'circle'
  | 'eyedropper'
  | 'select'
  | 'move-pattern';

export interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PixelClipboard {
  width: number;
  height: number;
  indices: Uint8Array; // width * height source palette indices
  paletteHex: string[]; // snapshot of source palette colors for cross-palette matching
  transparentZero: boolean; // true when source index 0 represents transparency
  sourceMode: ConstraintMode;
}

export interface TileStamp {
  id: string;
  name: string;
  pixels: Uint8Array; // 8*8 = 64 indices
}

export interface TileRowClash {
  tileX: number;
  tileY: number;
  row: number; // 0..7 within tile
  absY: number;
  uniqueColors: number[];
}

export interface ProjectDocument {
  id: string;
  name: string;
  profileId: string;
  profile: EditorProfile;
  palette: string[]; // #RRGGBB strings
  rgb333: [number, number, number][]; // 0..7 values for V9938 palettes
  activePalettePresetId?: string;
  layers: EditorLayer[];
  spritePatterns?: SpritePattern[];
  spriteFrames?: SpriteFrame[];
  activeFrameId?: string;
  updatedAt: number;
}

export interface SerializedLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  patternId?: string;
  pixels: number[];
  spriteColor: number;
  rowColors: number[];
  rowCC: boolean[];
  earlyClock: boolean;
  ignoreCollision: boolean;
}

export interface SerializedSpritePattern {
  id: string;
  name: string;
  pixels: number[];
  spriteColor?: number;
  rowColors?: number[];
  rowCC?: boolean[];
  paletteId?: string;
  maxLayers?: number;
}

export interface SerializedSpriteFrame {
  id: string;
  name: string;
  layers: SerializedLayer[];
}

export interface SerializedProject {
  version: 1;
  id: string;
  name: string;
  profile: EditorProfile;
  palette: string[];
  rgb333: [number, number, number][];
  activePalettePresetId?: string;
  layers: SerializedLayer[];
  spritePatterns?: SerializedSpritePattern[];
  spriteFrames?: SerializedSpriteFrame[];
  activeFrameId?: string;
  updatedAt: number;
}

export interface PatternPixelEdit {
  patternId: string | null; // null means active center layer (0,0)
  x: number;
  y: number;
  val: number; // 0|1 bitmask for Mode 1/2, or 0..15 color index for Top-Down
  colorIdx: number;
}

export interface HistorySnapshot {
  layers: EditorLayer[];
  palette: string[];
  rgb333: [number, number, number][];
  activePalettePresetId?: string;
  activeLayerId: string;
  spritePatterns?: SpritePattern[];
  spriteFrames?: SpriteFrame[];
  activeFrameId?: string;
  attachedPatterns?: Record<string, string>;
}

export interface HoveredPixelInfo {
  x: number;
  y: number;
  index: number;
  hex: string;
  tileX: number;
  tileY: number;
  rowInTile: number;
  // For MSX2 Sprite Mode 2 live bitwise OR readout
  stack?: {
    layerName: string;
    color: number;
    cc: boolean;
    opaque: boolean;
    runningColor: number;
  }[];
}
