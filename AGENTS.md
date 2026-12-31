# AGENTS.md

Guidelines for coding agents and contributors working in **RasterLab**.

## Project Snapshot

- **Stack**: React 19, TypeScript, Vite, Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css`), `lucide-react`.
- **Type**: Client-side SPA. All project persistence uses browser `localStorage` (`src/utils/storage.ts`).
- **Default Profile**: `msx2-sprite-16x16-topdown` (`BUILT_IN_PROFILES[0]` in `src/data/profiles.ts`).

## Commands & Verification

```bash
npm run dev      # Vite dev server on port 3000 (do not run long-lived watch commands in automated shells)
npm run lint     # TypeScript check: tsc --noEmit
npm run build    # Production bundle: vite build
```

Always run both `npm run build` and `npm run lint` after modifying code. For logic changes in `src/utils/spriteMode2Compiler.ts` or `src/utils/exporters.ts`, run targeted checks with `npx tsx -e "..."`.

## Directory Map

| Path | Responsibility |
| --- | --- |
| `src/App.tsx` | Root application state, undo/redo history, profile switching, top-down palette/layer handlers, modal orchestration |
| `src/types/editor.ts` | Core types (`EditorProfile`, `SpritePattern`, `SpriteFrame`, `EditorLayer`, `HistorySnapshot`, `SerializedProject`) and constants (`MSX2_SPRITE_PATTERN_LIMIT = 64`, `MSX2_SPRITE_MAX_PLANES = 4`) |
| `src/data/profiles.ts` | `BUILT_IN_PROFILES` and `getProfileById` (`BUILT_IN_PROFILES[0]` is default) |
| `src/data/palettes.ts` | `BUILT_IN_PALETTES`, RGB333/GRB332 conversions, V9938 byte packing, and stable unique preset numbering (`buildPalettePresetNumberMap`, `getPalettePresetNumber`) |
| `src/data/samples.ts` | Starter sample projects & blank profile initialization (`buildInitialSpritePoolAndFrames`, `buildSampleLayers`) |
| `src/utils/pixelEngine.ts` | Layer compositing, RGBA conversion, tile row clash detection, flip/shift buffer ops, `encodeSpriteMode2ColorByte`, ordered dither matrices (`BAYER_2X2`, `BAYER_4X4`, `BAYER_8X8`, `CLUSTER_4X4`) |
| `src/utils/spriteMode2Compiler.ts` | Exact MSX2 Sprite Mode 2 scanline checker, bitwise-OR (`CC`) basis solver, and deterministic palette-reordering optimizer (`optimizePaletteForMode2`, `remapSpritePixels`) |
| `src/utils/exporters.ts` | `prepareTopDownExport`, binary/BSAVE builders, Z80 ASM, C Header, BASIC `DATA` + optional MSX-BASIC `SCREEN 4` viewer, `.gpl`, PNG export, image quantization (`DitherMode`, `DITHER_MODE_OPTIONS`) |
| `src/utils/storage.ts` | `serializeProject` / `deserializeProject` and `localStorage` CRUD helpers |
| `src/components/CanvasViewport.tsx` | Interactive zoomed canvas, grids, clash overlays, pattern drag-and-drop |
| `src/components/SpritePoolDock.tsx` | Sprite/Pattern Pool and Animation Timeline dock (top-down mode shows `Sprite Pool (x)`, `+ Sprite`, no `+8`, no `/64` limit warning) |
| `src/components/PalettePanel.tsx` | Primary/secondary pair, swatch drag-reorder, RGB333/RGB888 editors, numbered palette presets in top-down mode |
| `src/components/LayersPanel.tsx` | Layer stack & per-row Mode 2 color/CC editor (hidden in `sprite_topdown` mode) |
| `src/components/ExportModal.tsx` | Format tabs, top-down compilation summary, `Layers (max 4)` auto/override picker, BASIC `SCREEN 4` viewer checkbox |
| `src/components/ImportModal.tsx` | Image import & quantization with ordered/error-diffusion dithering selector and strength slider; top-down multi-box 16×16 chunk importer with negative offsets and snap-to-grid toggle |
| `src/components/ProfilesModal.tsx` | Built-in/custom profile switcher (`withSample` defaults to `false` when loading a new profile) |

## Critical Domain Invariants

1. **Top-Down Sprite Mode (`constraintMode === 'sprite_topdown'`)**:
   - No live color/plane restrictions while painting; validation happens strictly during export.
   - Do **not** show editable layer stack controls (`LayersPanel`) or the `/64` pattern pool limit warning in this mode—hardware plane count is determined at export time.
   - Use "Sprite Pool" / "+ Sprite" terminology (without `+8`) in `SpritePoolDock.tsx`.
   - Every `SpritePattern` remembers its own `paletteId?: string` and `maxLayers?: number` (clamped `1..4`, default `4`).
   - Creating/importing a new Top-Down sprite inherits `activePalettePresetId` and defaults `maxLayers` to `4`; duplicating copies both from the source pattern.
   - Switching active sprite/frame/undo/redo restores that sprite's remembered palette.
   - In `SpritePoolDock.tsx`, each Top-Down miniature footer displays: **left** = slot index (`00`), **center** = clickable `maxLayers` (`1–4`), **right** = unique palette preset number.

2. **Palette Preset Numbering**:
   - Built-in palettes get fixed 1-based numbers from `BUILT_IN_PALETTES` order (`1 - V9938 Sprite OR 16`, `2 - MSX2 V9938 Default`, etc.).
   - Custom palettes are prepended in state (`[preset, ...customPalettes]`), so `buildPalettePresetNumberMap` iterates them **oldest-first** (reverse order) to keep existing custom palette numbers stable when new palettes are added.

3. **Export Compilation & Palette Optimization**:
   - Group Top-Down sprites by `paletteId`; optimize and reorder indices `1..15` (index `0` is **always** transparent and never remapped) jointly across all sprites sharing that palette.
   - Each sprite in a shared group is evaluated against its own `maxLayers` inside both `optimizePaletteForMode2` and `compileTopDownPatternToMode2`.
   - In `ExportModal.tsx`, `Layers (max 4):` defaults to the highest `maxLayers` across all exported sprites (`topDownMaxPlanesOverride === null`), with optional manual override and `Auto` reset.

4. **MSX2 V9938 & MSX-BASIC Rules**:
   - V9938 RGB333 palette pair encoding (`formatV9938PaletteBytes`): Byte 0 = `0 R2 R1 R0 0 B2 B1 B0`, Byte 1 = `0 0 0 0 0 G2 G1 G0`.
   - 16×16 MSX sprite pattern order is quadrant order: Top-Left (0–7), Bottom-Left (8–15), Top-Right (16–23), Bottom-Right (24–31).
   - Mode 2 Color Table stride is always **16 bytes per plane** (even for 8×8 sprites). Bit 6 (`0x40`) is the CC (OR-combination) flag.
   - Generated MSX-BASIC `SCREEN 4` code **must**:
     - Never pass a variable to `RESTORE` (use constant line numbers only).
     - Keep variable names distinct in their first 2 characters and lines well under 255 chars.
     - Use standard `SCREEN 4` VRAM addresses (`SP=&H3800`, `SC=&H1C00`, `SA=&H1E00`).
     - Keep `REM` lines ASCII-safe (replace `×` with `x`).
     - Scale dispatch line spacing dynamically so code lines never collide with `DATA` lines.

5. **Persistence Compatibility**:
   - New fields on `SpritePattern`, `ProjectDocument`, or `SerializedProject` must be optional and handled cleanly in `serializeProject`/`deserializeProject` so older `localStorage` entries and `.rasterlab.json` exports still load.
