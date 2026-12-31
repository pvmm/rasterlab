# Top-Down Sprite Editor & Mode 2 Compilation

The **MSX2 Sprite 16×16 (Top-Down)** profile (`msx2-sprite-16x16-topdown`) is the default editor when RasterLab opens. It removes live hardware restrictions while drawing and compiles everything into valid MSX2 V9938 Sprite Mode 2 planes on export.

## Core Workflow

1. **Draw freely** using all 16 colors (`0` = transparent, `1..15` = opaque) anywhere inside the 16×16 canvas.
2. **Assign a palette per sprite** using the Palette Panel.
   - Each palette preset carries a unique, stable number (e.g., `1 - V9938 Sprite OR 16`, `2 - MSX2 V9938 Default`, `4 - Horizon Sunset 16`).
   - Built-in palettes keep fixed numbers; custom palettes receive sequential numbers in creation order so existing numbers never shift.
   - Newly created or imported sprites inherit the currently active palette; duplicating copies the source sprite's palette.
   - Switching to another sprite in the Sprite Pool or Animation Timeline automatically restores that sprite's remembered palette.
3. **Set max layers per sprite (`1–4`)**:
   - Every sprite has its own `maxLayers` hardware limit (default `4`).
   - Change it either from the **Max layers** selector in the right inspector panel or by clicking the center number inside the sprite miniature in the Sprite Pool to cycle `1 → 2 → 3 → 4 → 1`.
4. **Manage the Sprite Pool**:
   - Top-Down mode labels the tab `Sprite Pool (x)` (no `/64` limit) and uses `+ Sprite` (no `+8` bulk add), because actual hardware pattern counts are only known after export compilation and palette optimization.
   - Drag miniatures to reorder slots; hover to duplicate or delete.

### Sprite Miniature Readout

Each Top-Down miniature footer displays three compact values left-to-right:

```text
00   3   2
│    │   └─ Assigned palette preset number (amber, hover for full name)
│    └───── Sprite max layers 1–4 (blue, click to cycle)
└────────── Slot index in Sprite Pool (gray)
```

## Importing 16×16 Sprite Chunks

In Top-Down mode, **Import Image** lets you place multiple movable 16×16 capture boxes over a sprite sheet:

- Use positive **or negative** `Offset X` / `Offset Y` values to align overhanging or offset sheets.
- Toggle **Snap to grid** on for 16px steps, or off for free 1px dragging and arrow-key nudging.
- Add (`+ Box`) or remove (`×`) capture boxes to import multiple sprites into the pool at once.
- Choose a **Dither** mode and **Strength** (0–200%):
  - **None (Nearest)** — exact closest palette match (best for clean pixel-art sheets).
  - **Ordered** — `Bayer 2×2`, `Bayer 4×4` *(default)*, `Bayer 8×8`, `Clustered Dot 4×4`, and `Checkerboard`.
  - **Error Diffusion** — `Floyd–Steinberg` and `Atkinson` (transparent sprite pixels do not receive diffused color error).

## Export-Time Compilation & Palette Optimization

When exporting to a hardware format (`MSX .SP2`, `Z80 ASM`, `C Header`, or `BASIC DATA`), `prepareTopDownExport` in `src/utils/exporters.ts`:

1. **Groups sprites by `paletteId`** so sprites sharing a palette are exported and optimized together.
2. **Checks each sprite against its own `maxLayers`**. In `ExportModal.tsx`, `Layers (max 4):` defaults to the **highest** `maxLayers` found across the exported sprites. Clicking `1–4` applies a temporary export-only override; clicking `Auto` resets to per-sprite limits.
3. **Reorders palette indices (`1..15`)** when `Allow CC (OR)` and `Reorder palette` are enabled:
   - Index `0` stays fixed as transparent.
   - Pixel values of all sprites in that palette group are remapped identically to match the reordered palette.
   - Uses precomputed 2-plane and 3-plane bitwise-OR cover masks, deterministic heuristic seeds, simulated annealing, and greedy refinement to minimize stacked planes.
4. **Compiles each scanline row** to minimal Mode 2 planes (`planePatterns`, `planeColors` with `CC` bit 6 = `0x40`, `planeCC`, `planeColorIndices`).

### Understanding Optimization Metrics

In the export check summary, each palette group may report:

- **`Reordered: 8->6 planes`** — Total hardware sprite planes summed across all sprites using that palette (each sprite counts as its busiest scanline row).
- **`peak 4->3`** — Highest number of stacked planes required by any single scanline across those sprites.
- **`row-planes 75->67`** — Sum of planes required across every non-empty scanline in those sprites (fine-grained tie-breaker for the cleanest packing).

### `1 - V9938 Sprite OR 16` vs `2 - MSX2 V9938 Default`

- **`2 - MSX2 V9938 Default`** is the authentic, read-only MSX2 power-on palette.
- **`1 - V9938 Sprite OR 16`** is an editable palette curated for manual Mode 2 bitwise-OR (`CC`) stacking, where power-of-two base indices blend into natural intermediate hues: `2 | 4 = 6` (Violet), `2 | 8 = 10` (Seafoam), `4 | 8 = 12` (Signal Orange), and `2 | 4 | 8 = 14` (Warm Cream).
- In Top-Down mode, automatic palette reordering lets you start with any palette you like—the exporter finds an optimal index ordering automatically.
