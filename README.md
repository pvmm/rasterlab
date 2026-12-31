# RasterLab

**RasterLab** is a browser-based retro pixel art editor focused on **MSX1 (TMS9918A)** and **MSX2 (V9938)** graphics, featuring a Top-Down 16-color sprite workflow, OR-stacked Sprite Mode 2 tools, tile map constraints, custom RGB333 palettes, and direct binary/code export.

## Quick Start

```bash
npm install
npm run dev      # Start Vite dev server on http://localhost:3000
npm run lint     # Type-check with TypeScript (tsc --noEmit)
npm run build    # Production build to dist/
npm run preview  # Preview production build
```

## Key Features

- **Top-Down Sprite Editor (Default)** — Paint 16×16 sprites freely with all 16 colors anywhere, no live scanline restrictions. On export, RasterLab compiles each sprite into stacked MSX2 Mode 2 hardware planes (respecting each sprite's `maxLayers` 1–4 setting) and automatically reorders palette indices (1–15, keeping 0 transparent) to minimize hardware planes.
- **Per-Sprite Palettes & Layer Limits** — In Top-Down mode, every sprite in the Sprite Pool remembers its own assigned palette preset (numbered uniquely, e.g., `2 - MSX2 V9938 Default`) and its own max layer cap (1–4). Switching sprites restores that sprite's palette automatically.
- **MSX1 / MSX2 Sprite Modes (1 & 2)** — Shared pattern pool, animation timeline with FPS/cycle preview, manual per-row color table and `CC` (bit 6) bitwise-OR stacking.
- **Tile Maps & Bitmaps** — Live 8×1 two-color row clash checking for `SCREEN 2` and `SCREEN 4`, plus packed 2bpp/4bpp/8bpp bitmap modes (`SCREEN 5`, `6`, `7`, `8`) with optional 2:1 CRT aspect preview.
- **Flexible Image Import** — Quantize PNG/JPG/WebP images onto any profile palette with selectable dithering (**None**, **Ordered**: Bayer 2×2 / 4×4 / 8×8, Clustered Dot 4×4, Checkerboard, and **Error Diffusion**: Floyd–Steinberg, Atkinson) plus a **Strength** slider (0–200%). In Top-Down mode, pick multiple 16×16 capture boxes with negative/positive offsets and toggleable snap-to-grid.
- **Hardware-Ready Exports** — MSX binary (`.sp2`, `.spr`, `.sc2`–`.sc8`) with optional 7-byte BSAVE header (`0xFE`), PNG, Z80 ASM, C Header, GIMP `.gpl`, Project JSON, and MSX-BASIC `DATA` with an optional self-contained **`SCREEN 4` viewer program** (press `SPACE` to cycle sprites and swap palettes).
- **Local Persistence** — Projects, custom palettes, and custom profiles are saved in browser `localStorage` with full JSON import/export.

## Built-In Profiles

| Profile ID | Name | Size | Colors | Mode | Ext |
| --- | --- | --- | --- | --- | --- |
| `msx2-sprite-16x16-topdown` | MSX2 Sprite 16×16 (Top-Down) *(default)* | 16×16 | 16 (RGB333) | `sprite_topdown` | `.sp2` |
| `msx2-sprite-16x16` | MSX2 Sprite 16×16 (Mode 2) | 16×16 | 16 (RGB333) | `sprite_mode2` | `.sp2` |
| `msx2-sprite-8x8` | MSX2 Sprite 8×8 (Mode 2) | 8×8 | 16 (RGB333) | `sprite_mode2` | `.sp2` |
| `msx1-sprite-16x16` | MSX1 Sprite 16×16 (Mode 1) | 16×16 | 16 (Fixed) | `sprite_mode1` | `.spr` |
| `msx1-sprite-8x8` | MSX1 Sprite 8×8 (Mode 1) | 8×8 | 16 (Fixed) | `sprite_mode1` | `.spr` |
| `msx1-screen2` | MSX1 SCREEN 2 (Graphic 2) | 256×192 | 16 (Fixed) | `tilemap_8x1` | `.sc2` |
| `msx2-screen4` | MSX2 SCREEN 4 (Graphic 3) | 256×192 | 16 (RGB333) | `tilemap_8x1` | `.sc4` |
| `msx2-screen5` | MSX2 SCREEN 5 (Graphic 4) | 256×212 | 16 (RGB333) | `bitmap` | `.sc5` |
| `msx2-screen6` | MSX2 SCREEN 6 (Graphic 5) | 512×212 | 4 (RGB333) | `bitmap` | `.sc6` |
| `msx2-screen7` | MSX2 SCREEN 7 (Graphic 6) | 512×212 | 16 (RGB333) | `bitmap` | `.sc7` |
| `msx2-screen8` | MSX2 SCREEN 8 (Graphic 7) | 256×212 | 256 (GRB332) | `bitmap` | `.sc8` |

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `B` / `E` / `G` | Pencil / Eraser / Flood fill |
| `L` / `R` / `C` | Pixel line / Rectangle / Circle |
| `I` or `Alt+Click` | Color picker (eyedropper) |
| `M` / `V` | Marquee select / Move or detach patterns |
| `X` | Swap primary & secondary colors |
| `Right-click` | Paint secondary color |
| `Scroll wheel` / `Space+Drag` | Zoom / Pan canvas |
| `#` | Toggle pixel grid |
| `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` | Undo / Redo |

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — Code structure, state model, storage keys, and rendering pipeline.
- [`docs/top-down-sprites.md`](docs/top-down-sprites.md) — Top-Down Sprite Editor workflow, per-sprite palettes & max layers, OR compilation, and palette reordering metrics.
- [`docs/exports-and-msx-basic.md`](docs/exports-and-msx-basic.md) — Export formats, VRAM layout, V9938 byte encodings, and MSX-BASIC `SCREEN 4` viewer details.
- [`AGENTS.md`](AGENTS.md) — Engineering guidelines, invariants, and verification commands for AI agents and contributors.
