# Exports & MSX-BASIC SCREEN 4 Viewer

RasterLab exports pixel art, palettes, and compiled sprite planes in 7 formats from the **Export** modal.

## Export Formats

| Format | Output | Notes |
| --- | --- | --- |
| **MSX Binary** | `.sp2`, `.spr`, `.sc2`–`.sc8` | Raw hardware bytes, optional 7-byte BSAVE header (`0xFE`), optional V9938 RGB333 palette(s) (32B each) |
| **PNG Image** | `.png` | Nearest-neighbor scaled (`1×`–`16×`), optional transparent index `0`, optional 2:1 CRT aspect for 512-wide modes |
| **Z80 ASM** | `.asm` | `DB` byte tables for patterns, color tables, and (reordered) palettes |
| **C Header** | `.h` | `static const uint8_t` arrays and `#define` counts (including per-sprite palette indices for multi-palette Top-Down sets) |
| **BASIC DATA** | `.bas` | Hex `&H..` `DATA` statements for sprites/palettes, plus optional MSX-BASIC `SCREEN 4` viewer code |
| **Palette .GPL** | `.gpl` | Standard GIMP palette file |
| **Project JSON** | `.rasterlab.json` | Complete lossless project backup (all sprites, frames, palettes, and `maxLayers`) |

> Hardware exports (`Binary`, `ASM`, `C`, `BASIC`) are blocked when a Top-Down sprite exceeds its stacked layer limit or when a non-Top-Down sprite table exceeds the 64-pattern MSX2 limit without selecting a subset. `PNG` and `JSON` remain available at all times.

## MSX2 Hardware Formats

### V9938 RGB333 Palette Bytes (32 bytes / 16 colors)

Each color uses 2 bytes (`r`, `g`, `b` each `0..7`):

- Byte 0 (`RB`): `(r << 4) | b` (`0 R2 R1 R0 0 B2 B1 B0`)
- Byte 1 (`G`): `g` (`0 0 0 0 0 G2 G1 G0`)

### 16×16 Sprite Pattern Order (32 bytes)

Stored in authentic MSX quadrant order (1 bit per pixel, MSB on the left):

1. Bytes `0..7`: Top-Left 8×8
2. Bytes `8..15`: Bottom-Left 8×8
3. Bytes `16..23`: Top-Right 8×8
4. Bytes `24..31`: Bottom-Right 8×8

### Sprite Mode 2 Color Table (16 bytes / plane)

- One byte per scanline row (`0..15`). For 8×8 sprites, the first 8 rows are exported and the hardware table stride remains 16 bytes per plane.
- Low nibble (`0x0F`): color index `0..15`.
- Bit 6 (`0x40`): **CC (Color Combination)** flag enabling bitwise-OR blending with lower-priority planes.

### MSX2 `SCREEN 4` VRAM Defaults

| Address | Table | Size |
| --- | --- | --- |
| `&H1C00` | Sprite Color Table (Mode 2) | 512 bytes (`32 planes × 16 bytes`) |
| `&H1E00` | Sprite Attribute Table (SAT) | 128 bytes (`32 planes × 4 bytes`) |
| `&H3800` | Sprite Pattern Generator Table | 2048 bytes (`64 × 32 bytes`) |

## MSX-BASIC `SCREEN 4` Display Code

In the **BASIC DATA** tab for any sprite profile, check:

> **Include MSX-BASIC `SCREEN 4` display code (press `SPACE` to cycle sprites)**

This generates a standalone, MSX-BASIC compatible `.bas` program that:

1. Enters **`SCREEN 4,2`** (16×16 sprites) or **`SCREEN 4,0`** (8×8 sprites) with `DEFINT A-Z` and `COLOR 15,0,0:CLS`.
2. Sets `SP=&H3800`, `SC=&H1C00`, and `SA=&H1E00`.
3. Displays one centered sprite at a time (avoiding the 8-sprites-per-scanline and 32-plane limits).
4. Waits for the **`SPACE`** key (`IF INKEY$<>" " THEN 80`) and wraps cleanly through all exported sprites (`SN=SN+1:IF SN>=TS THEN SN=0`).
5. On every sprite switch, loads that sprite's exact assigned (and reordered) V9938 palette via:
   ```basic
   FOR C=0 TO 15:READ A,B:COLOR=(C,A\16,B AND 7,A AND 15):NEXT C
   ```
6. Loads the sprite's pattern bytes into `SP`, Mode 2 color bytes (including CC bit 6) into `SC`, and writes `(SY-1, SX, P*4, 0)` into `SA` (or `P` for 8×8 sprites), terminating unused planes with `216` (`&HD8`).

All `RESTORE` statements use literal line numbers, variable names are distinct in their first 2 characters, `REM` headers are ASCII-safe, and dispatch lines scale dynamically so code lines never collide with `DATA` lines.
