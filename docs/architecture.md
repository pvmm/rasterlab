# Architecture

RasterLab is a client-side React + TypeScript + Vite single-page application using Tailwind CSS v4. All image processing, MSX2 hardware compilation, palette optimization, and file exports run directly in the browser.

## Module Layout

```text
src/
├── App.tsx                       # Root state, undo/redo, profile/palette/sprite orchestration
├── main.tsx                      # React entry point
├── index.css                     # Tailwind CSS v4 import & studio theme styles
├── types/editor.ts               # Domain types, serialized schemas, MSX2 constants
├── data/
│   ├── profiles.ts               # Built-in MSX1/MSX2 profiles (Top-Down default at index 0)
│   ├── palettes.ts               # Built-in palettes, RGB333/GRB332 math, preset numbering
│   └── samples.ts                # Starter showcase sprites & blank profile builders
├── utils/
│   ├── pixelEngine.ts            # Compositing, RGBA rendering, clash checks, buffer ops, dither matrices
│   ├── spriteMode2Compiler.ts    # Mode 2 scanline compiler, OR solver, palette optimizer
│   ├── exporters.ts              # Binary/BSAVE, ASM, C, BASIC (+ SCREEN 4 viewer), GPL, PNG, quantization/dithering
│   └── storage.ts                # Project serialization & localStorage persistence
└── components/
    ├── CanvasViewport.tsx        # Zoomable/pannable pixel canvas & drag-drop zones
    ├── ToolRail.tsx              # Drawing tools & shape/brush options
    ├── SpritePoolDock.tsx        # Sprite/Pattern pool & animation timeline dock
    ├── PalettePanel.tsx          # Color pair, swatch drag-swap, RGB333/888 editors, presets
    ├── LayersPanel.tsx           # Layer stack & Mode 2 per-row CC/color table editor
    ├── TilemapPanel.tsx          # 8×8 tile inspector & stamp palette for SCREEN 2/4
    ├── ExportModal.tsx           # Export preview, Top-Down checks, BASIC viewer toggle
    ├── ImportModal.tsx           # Image quantization (ordered/diffusion dithering) & 16×16 chunk importer
    ├── ProfilesModal.tsx         # Built-in/custom profile creation & switching
    └── ShortcutsModal.tsx        # Keyboard shortcut reference
```

## State & Data Flow

1. **Profiles** (`EditorProfile`) define dimensions, `maxColors` (`4 | 16 | 256`), `paletteType` (`msx1_fixed | v9938_rgb333 | msx2_rgb332 | custom_rgb888`), and `constraintMode` (`bitmap | tilemap_8x1 | sprite_mode1 | sprite_mode2 | sprite_topdown`).
2. **Sprite Pool & Frames** (`SpritePattern[]` + `SpriteFrame[]`) back all sprite profiles:
   - Each `SpritePattern` holds raw pixel data (`0/1` bitmask for Mode 1/2, or `0..15` palette index for Top-Down), Mode 1/2 color attributes, and optional Top-Down metadata (`paletteId`, `maxLayers`).
   - Each `SpriteFrame` references pool entries via `layer.patternId`.
   - Painting on the active layer updates both the layer buffer and its linked `SpritePattern`.
3. **Undo/Redo** stores deep-cloned `HistorySnapshot` objects containing `layers`, `palette`, `rgb333`, `activePalettePresetId`, `activeLayerId`, and (for sprite modes) `spritePatterns`, `spriteFrames`, `activeFrameId`, and `attachedPatterns`.
4. **Palette Forking**: Built-in read-only presets (`MSX2 V9938 Default`, `MSX1 TMS9918A Fixed`) cannot be mutated directly. Editing or reordering a read-only preset automatically forks a custom copy (`<name> changed (N)`) and binds it cleanly.

## Browser Storage Keys

Stored in `localStorage` via `src/utils/storage.ts`:

| Key | Contents | Limit |
| --- | --- | --- |
| `rasterlab_projects_v1` | Array of `SerializedProject` (version `1`) | Up to 15 projects |
| `rasterlab_palettes_v1` | Array of custom `PalettePreset` | Unbounded |
| `rasterlab_profiles_v1` | Array of custom `EditorProfile` | Unbounded |

Full project state (including all sprites, per-sprite palettes, and per-sprite `maxLayers`) can also be exported and re-imported via `.rasterlab.json`.
