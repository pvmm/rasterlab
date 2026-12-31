import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import type {
  EditorLayer,
  EditorProfile,
  HoveredPixelInfo,
  PatternPixelEdit,
  PixelClipboard,
  SelectionRect,
  SpritePattern,
  TileRowClash,
  ToolId,
} from '../types/editor';
import {
  buildPasteRemap,
  compositeLayers,
  computeConstrainedPaste,
  getBresenhamLine,
  getBrushOffsets,
  getEllipsePoints,
  getEnforcedTileRowColorPixels,
  getRectPoints,
  getSpriteMode2PixelTrace,
  renderIndexedToRgba,
  floodFill,
} from '../utils/pixelEngine';
import { formatBinaryByte, formatHexByte, grb332IndexToLevels } from '../data/palettes';

interface CanvasViewportProps {
  profile: EditorProfile;
  palette: string[];
  layers: EditorLayer[];
  activeLayerId: string;
  isolateLayerId: string | null;
  activeTool: ToolId;
  primaryColor: number;
  secondaryColor: number;
  brushSize: number;
  shapeFilled: boolean;
  mirrorH: boolean;
  mirrorV: boolean;
  showPixelGrid: boolean;
  showTileGrid: boolean;
  showClashOverlay: boolean;
  strictTileMode: boolean;
  crtAspect: boolean;
  onToggleCrtAspect: () => void;
  selection: SelectionRect | null;
  onChangeSelection: (sel: SelectionRect | null) => void;
  clashes: TileRowClash[];
  activeTile: { tx: number; ty: number };
  onSelectTile: (tx: number, ty: number) => void;
  onBeginStroke: () => void;
  onUpdateActiveLayerPixels: (updater: (pixels: Uint8Array, layer: EditorLayer) => void) => void;
  onUpdateSpriteRowColor: (layerId: string, y: number, color: number) => void;
  onPickColor: (colorIndex: number, isSecondary: boolean) => void;
  stampMode: Uint8Array | null;
  onClearStamp: () => void;
  onHoverRowChange?: (y: number | null) => void;
  // MSX2 Sprite 16x16 multi-pattern 3x3 workspace props
  spritePatterns?: SpritePattern[];
  attachedPatterns?: Record<string, string>;
  draggingPoolPatternId?: string | null;
  onAttachPattern?: (slotKey: string, patternId: string) => void;
  onMoveAttachedPattern?: (fromKey: string, toKey: string) => void;
  onDetachPattern?: (slotKey: string) => void;
  onApplyMultiPatternEdits?: (edits: PatternPixelEdit[]) => void;
  onClearPoolDrag?: () => void;
  // Selection copy/paste props
  activeFrameId?: string;
  clipboard?: PixelClipboard | null;
  onSetClipboard?: (clip: PixelClipboard) => void;
  onNotify?: (msg: string) => void;
}

const NEIGHBOR_SLOTS: { dx: number; dy: number; key: string; label: string }[] = [
  { dx: -1, dy: -1, key: '-1,-1', label: 'TL' },
  { dx: 0, dy: -1, key: '0,-1', label: 'T' },
  { dx: 1, dy: -1, key: '1,-1', label: 'TR' },
  { dx: -1, dy: 0, key: '-1,0', label: 'L' },
  { dx: 1, dy: 0, key: '1,0', label: 'R' },
  { dx: -1, dy: 1, key: '-1,1', label: 'BL' },
  { dx: 0, dy: 1, key: '0,1', label: 'B' },
  { dx: 1, dy: 1, key: '1,1', label: 'BR' },
];

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  profile,
  palette,
  layers,
  activeLayerId,
  isolateLayerId,
  activeTool,
  primaryColor,
  secondaryColor,
  brushSize,
  shapeFilled,
  mirrorH,
  mirrorV,
  showPixelGrid,
  showTileGrid,
  showClashOverlay,
  strictTileMode,
  crtAspect,
  onToggleCrtAspect,
  selection,
  onChangeSelection,
  clashes,
  activeTile,
  onSelectTile,
  onBeginStroke,
  onUpdateActiveLayerPixels,
  onUpdateSpriteRowColor,
  onPickColor,
  stampMode,
  onClearStamp,
  onHoverRowChange,
  spritePatterns = [],
  attachedPatterns = {},
  draggingPoolPatternId = null,
  onAttachPattern,
  onMoveAttachedPattern,
  onDetachPattern,
  onApplyMultiPatternEdits,
  onClearPoolDrag,
  activeFrameId,
  clipboard = null,
  onSetClipboard,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [zoom, setZoom] = useState(16);
  const [pinchZoomEnabled, setPinchZoomEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rasterlab_pinch_zoom') === 'true';
    } catch {
      return false;
    }
  });
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [hovered, setHovered] = useState<HoveredPixelInfo | null>(null);

  const togglePinchZoom = useCallback(() => {
    setPinchZoomEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('rasterlab_pinch_zoom', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Drag state stored in refs for 60fps painting without lag
  const dragStateRef = useRef<{
    active: boolean;
    mode: 'draw' | 'pan' | 'shape' | 'select' | 'move-pattern' | 'move-paste';
    isRightButton: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    startPx: number;
    startPy: number;
    lastPx: number;
    lastPy: number;
    colorToUse: number;
    strokeStarted: boolean;
    moveFromKey: string | null;
    pasteOriginX: number;
    pasteOriginY: number;
  }>({
    active: false,
    mode: 'draw',
    isRightButton: false,
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
    startPx: 0,
    startPy: 0,
    lastPx: 0,
    lastPy: 0,
    colorToUse: 1,
    strokeStarted: false,
    moveFromKey: null,
    pasteOriginX: 0,
    pasteOriginY: 0,
  });

  const [previewPts, setPreviewPts] = useState<[number, number][] | null>(null);
  const [previewSel, setPreviewSel] = useState<SelectionRect | null>(null);
  const [floatingPaste, setFloatingPaste] = useState<{ x: number; y: number } | null>(null);
  const [dropHoverSlot, setDropHoverSlot] = useState<string | null>(null);
  const [isExternalPoolDrag, setIsExternalPoolDrag] = useState(false);
  const [movingFromSlot, setMovingFromSlot] = useState<string | null>(null);
  const [movingTargetSlot, setMovingTargetSlot] = useState<string | null | undefined>(undefined);

  const isTopDown = profile.constraintMode === 'sprite_topdown';
  const isBitmaskSprite =
    profile.constraintMode === 'sprite_mode1' || profile.constraintMode === 'sprite_mode2';
  const isSprite = isBitmaskSprite || isTopDown;
  const isMultiPattern =
    (profile.constraintMode === 'sprite_mode2' || isTopDown) &&
    profile.width === 16 &&
    profile.height === 16;
  const isWidePixel = profile.pixelAspectRatio < 1;
  const aspectScaleY = crtAspect && isWidePixel ? 2 : 1;

  // Map patternId -> index & SpritePattern for quick lookup
  const patternMap = useMemo(() => {
    const m = new Map<string, { pat: SpritePattern; index: number }>();
    spritePatterns.forEach((pat, index) => m.set(pat.id, { pat, index }));
    return m;
  }, [spritePatterns]);

  // Filter valid attached patterns (ignore any deleted patternIds)
  const validAttached = useMemo(() => {
    if (!isMultiPattern) return {} as Record<string, string>;
    const out: Record<string, string> = {};
    for (const { key } of NEIGHBOR_SLOTS) {
      const patId = attachedPatterns[key];
      if (patId && patternMap.has(patId)) {
        out[key] = patId;
      }
    }
    return out;
  }, [isMultiPattern, attachedPatterns, patternMap]);

  const attachedCount = Object.keys(validAttached).length;
  const showMultiGrid = isMultiPattern && (attachedCount > 0 || activeTool === 'move-pattern');

  // Virtual 3x3 cell bounds (in 16x16 cell coordinates relative to center 0,0)
  const cellBounds = useMemo(() => {
    if (!showMultiGrid) {
      return { minDx: 0, maxDx: 0, minDy: 0, maxDy: 0, cols: 1, rows: 1 };
    }
    if (activeTool === 'move-pattern') {
      return { minDx: -1, maxDx: 1, minDy: -1, maxDy: 1, cols: 3, rows: 3 };
    }
    let minDx = 0;
    let maxDx = 0;
    let minDy = 0;
    let maxDy = 0;
    for (const key of Object.keys(validAttached)) {
      const [dx, dy] = key.split(',').map(Number);
      if (dx < minDx) minDx = dx;
      if (dx > maxDx) maxDx = dx;
      if (dy < minDy) minDy = dy;
      if (dy > maxDy) maxDy = dy;
    }
    return {
      minDx,
      maxDx,
      minDy,
      maxDy,
      cols: maxDx - minDx + 1,
      rows: maxDy - minDy + 1,
    };
  }, [showMultiGrid, activeTool, validAttached]);

  const virtualW = cellBounds.cols * profile.width;
  const virtualH = cellBounds.rows * profile.height;

  // Compute composited pixel buffer for center (0,0) whenever layers or profile change
  const composed = useMemo(
    () => compositeLayers(layers, profile.width, profile.height, profile.constraintMode, isolateLayerId),
    [layers, profile.width, profile.height, profile.constraintMode, isolateLayerId]
  );

  // Build virtual composited buffer & occupied mask across all attached multi-pattern cells
  const { virtualComposed, virtualOccupied } = useMemo(() => {
    if (!showMultiGrid) {
      return { virtualComposed: composed, virtualOccupied: null as Uint8Array | null };
    }
    const buf = new Uint8Array(virtualW * virtualH);
    const occ = new Uint8Array(virtualW * virtualH);

    // Center (0, 0) cell from composed active frame layers
    const cx0 = -cellBounds.minDx * profile.width;
    const cy0 = -cellBounds.minDy * profile.height;
    for (let y = 0; y < profile.height; y++) {
      for (let x = 0; x < profile.width; x++) {
        const vi = (cy0 + y) * virtualW + (cx0 + x);
        buf[vi] = composed[y * profile.width + x];
        occ[vi] = 1;
      }
    }

    // Attached neighbor cells (each pattern renders strictly with its own color collection)
    for (const { dx, dy, key } of NEIGHBOR_SLOTS) {
      const patId = validAttached[key];
      if (!patId) continue;
      const entry = patternMap.get(patId);
      if (!entry) continue;
      const ox = (dx - cellBounds.minDx) * profile.width;
      const oy = (dy - cellBounds.minDy) * profile.height;
      for (let y = 0; y < profile.height; y++) {
        const rowColor = (entry.pat.rowColors[y] ?? entry.pat.spriteColor) & 0x0f;
        for (let x = 0; x < profile.width; x++) {
          const vi = (oy + y) * virtualW + (ox + x);
          occ[vi] = 1;
          const pv = entry.pat.pixels[y * profile.width + x];
          if (pv !== 0) {
            buf[vi] = isTopDown ? pv & 0x0f : rowColor;
          }
        }
      }
    }

    return { virtualComposed: buf, virtualOccupied: occ };
  }, [showMultiGrid, composed, virtualW, virtualH, cellBounds, profile.width, profile.height, validAttached, patternMap, isTopDown]);

  // Cancel any uncommitted floating paste when switching profile, frame, or active layer
  useEffect(() => {
    setFloatingPaste(null);
  }, [profile.id, activeFrameId, activeLayerId]);

  // Compute live hardware-constrained preview for floating paste
  const floatingPastePreview = useMemo(() => {
    if (!floatingPaste || !clipboard) return null;
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    const basePixels =
      showMultiGrid || !activeLayer ? virtualComposed : activeLayer.pixels;
    return computeConstrainedPaste(
      clipboard,
      floatingPaste.x,
      floatingPaste.y,
      basePixels,
      virtualComposed,
      virtualW,
      virtualH,
      profile.constraintMode,
      strictTileMode,
      palette,
      activeLayer?.rowColors,
      activeLayer?.spriteColor,
      virtualOccupied
    );
  }, [
    floatingPaste,
    clipboard,
    layers,
    activeLayerId,
    showMultiGrid,
    virtualComposed,
    virtualW,
    virtualH,
    profile.constraintMode,
    strictTileMode,
    palette,
    virtualOccupied,
  ]);

  // Fit-to-viewport helper
  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const padX = showMultiGrid ? 64 : 56;
    const padY = showMultiGrid ? 64 : 56;
    const availW = Math.max(80, rect.width - padX);
    const availH = Math.max(80, rect.height - padY);
    const effectiveH = virtualH * aspectScaleY;
    const fitZoom = Math.min(availW / virtualW, availH / effectiveH);
    const nextZoom = virtualW <= 48
      ? Math.max(3, Math.min(36, Math.floor(fitZoom)))
      : Math.max(1, Math.min(12, Math.floor(fitZoom * 2) / 2));
    setZoom(nextZoom);
    el.scrollLeft = 0;
    el.scrollTop = 0;
  }, [virtualW, virtualH, aspectScaleY, showMultiGrid]);

  // Refit whenever profile or multi-pattern grid dimensions change
  useEffect(() => {
    const id = requestAnimationFrame(() => fitToScreen());
    return () => cancelAnimationFrame(id);
  }, [profile.id, virtualW, virtualH, fitToScreen]);

  // Spacebar panning
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isInputFocused(e.target)) {
        e.preventDefault();
        setIsSpaceHeld(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceHeld(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Build offscreen crisp image data canvas (uses live constrained paste preview when pasting)
  useEffect(() => {
    let off = offscreenRef.current;
    if (!off) {
      off = document.createElement('canvas');
      offscreenRef.current = off;
    }
    if (off.width !== virtualW || off.height !== virtualH) {
      off.width = virtualW;
      off.height = virtualH;
    }
    const ctx = off.getContext('2d');
    if (!ctx) return;
    const displayPixels = floatingPastePreview ? floatingPastePreview.previewColors : virtualComposed;
    const imgData = renderIndexedToRgba(displayPixels, virtualW, virtualH, palette, isSprite);
    ctx.putImageData(imgData, 0, 0);
  }, [floatingPastePreview, virtualComposed, virtualW, virtualH, palette, isSprite]);

  const drawW = Math.round(virtualW * zoom);
  const drawH = Math.round(virtualH * zoom * aspectScaleY);

  // Render overlay canvas (pixels + checkerboard + grids + clashes + selection + live shape preview)
  useEffect(() => {
    const canvas = canvasRef.current;
    const off = offscreenRef.current;
    if (!canvas || !off) return;

    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, drawW, drawH);

    const pxW = drawW / virtualW;
    const pxH = drawH / virtualH;

    // Neutral dark checkerboard for transparent sprite pixels (only on occupied cells in multi-pattern mode)
    if (isSprite) {
      const cell = Math.max(4, Math.min(16, Math.round(zoom / 2)));
      if (showMultiGrid) {
        for (let cy = cellBounds.minDy; cy <= cellBounds.maxDy; cy++) {
          for (let cx = cellBounds.minDx; cx <= cellBounds.maxDx; cx++) {
            const isCenter = cx === 0 && cy === 0;
            const key = `${cx},${cy}`;
            if (!isCenter && !validAttached[key]) continue;
            const rx = Math.floor((cx - cellBounds.minDx) * profile.width * pxW);
            const ry = Math.floor((cy - cellBounds.minDy) * profile.height * pxH);
            const rw = Math.ceil(profile.width * pxW);
            const rh = Math.ceil(profile.height * pxH);
            ctx.save();
            ctx.beginPath();
            ctx.rect(rx, ry, rw, rh);
            ctx.clip();
            for (let y = ry; y < ry + rh; y += cell) {
              for (let x = rx; x < rx + rw; x += cell) {
                const even = (Math.floor((x - rx) / cell) + Math.floor((y - ry) / cell)) % 2 === 0;
                ctx.fillStyle = even ? '#1B1F26' : '#242933';
                ctx.fillRect(x, y, cell, cell);
              }
            }
            ctx.restore();
          }
        }
      } else {
        for (let y = 0; y < drawH; y += cell) {
          for (let x = 0; x < drawW; x += cell) {
            const even = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
            ctx.fillStyle = even ? '#1B1F26' : '#242933';
            ctx.fillRect(x, y, cell, cell);
          }
        }
      }
    } else {
      ctx.fillStyle = '#0B0D10';
      ctx.fillRect(0, 0, drawW, drawH);
    }

    // Crisp image pixels
    ctx.drawImage(off, 0, 0, drawW, drawH);

    // Live shape preview
    if (previewPts && previewPts.length > 0) {
      const c = dragStateRef.current.colorToUse;
      const hex = palette[c] || '#FFFFFF';
      ctx.fillStyle = c === 0 && isSprite ? 'rgba(229, 107, 111, 0.55)' : hex;
      for (const [x, y] of previewPts) {
        if (x < 0 || x >= virtualW || y < 0 || y >= virtualH) continue;
        if (virtualOccupied && !virtualOccupied[y * virtualW + x]) continue;
        ctx.fillRect(Math.floor(x * pxW), Math.floor(y * pxH), Math.ceil(pxW), Math.ceil(pxH));
      }
    }

    // Pixel grid (auto-hide when pixels are tiny)
    if (showPixelGrid && pxW >= 5) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (showMultiGrid) {
        for (let cy = cellBounds.minDy; cy <= cellBounds.maxDy; cy++) {
          for (let cx = cellBounds.minDx; cx <= cellBounds.maxDx; cx++) {
            const isCenter = cx === 0 && cy === 0;
            const key = `${cx},${cy}`;
            if (!isCenter && !validAttached[key]) continue;
            const ox = (cx - cellBounds.minDx) * profile.width;
            const oy = (cy - cellBounds.minDy) * profile.height;
            for (let x = 1; x < profile.width; x++) {
              const sx = Math.round((ox + x) * pxW) + 0.5;
              ctx.moveTo(sx, oy * pxH);
              ctx.lineTo(sx, (oy + profile.height) * pxH);
            }
            for (let y = 1; y < profile.height; y++) {
              const sy = Math.round((oy + y) * pxH) + 0.5;
              ctx.moveTo(ox * pxW, sy);
              ctx.lineTo((ox + profile.width) * pxW, sy);
            }
          }
        }
      } else {
        for (let x = 1; x < virtualW; x++) {
          const sx = Math.round(x * pxW) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, drawH);
        }
        for (let y = 1; y < virtualH; y++) {
          const sy = Math.round(y * pxH) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(drawW, sy);
        }
      }
      ctx.stroke();
    }

    // 8x8 Tile / MSX Sprite Quadrant Grid
    if (showTileGrid && (pxW * 8 >= 10)) {
      ctx.strokeStyle = isSprite ? 'rgba(217, 155, 38, 0.35)' : 'rgba(217, 155, 38, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (showMultiGrid) {
        for (let cy = cellBounds.minDy; cy <= cellBounds.maxDy; cy++) {
          for (let cx = cellBounds.minDx; cx <= cellBounds.maxDx; cx++) {
            const isCenter = cx === 0 && cy === 0;
            const key = `${cx},${cy}`;
            if (!isCenter && !validAttached[key]) continue;
            const ox = (cx - cellBounds.minDx) * profile.width;
            const oy = (cy - cellBounds.minDy) * profile.height;
            const sx = Math.round((ox + 8) * pxW) + 0.5;
            ctx.moveTo(sx, oy * pxH);
            ctx.lineTo(sx, (oy + profile.height) * pxH);
            const sy = Math.round((oy + 8) * pxH) + 0.5;
            ctx.moveTo(ox * pxW, sy);
            ctx.lineTo((ox + profile.width) * pxW, sy);
          }
        }
      } else {
        for (let x = 8; x < virtualW; x += 8) {
          const sx = Math.round(x * pxW) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, drawH);
        }
        for (let y = 8; y < virtualH; y += 8) {
          const sy = Math.round(y * pxH) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(drawW, sy);
        }
      }
      ctx.stroke();
    }

    // Multi-pattern 16x16 cell borders (solid amber center, blue neighbors, dashed empty slots)
    if (showMultiGrid) {
      for (let cy = cellBounds.minDy; cy <= cellBounds.maxDy; cy++) {
        for (let cx = cellBounds.minDx; cx <= cellBounds.maxDx; cx++) {
          const isCenter = cx === 0 && cy === 0;
          const key = `${cx},${cy}`;
          const hasPat = isCenter || Boolean(validAttached[key]);
          const rx = Math.floor((cx - cellBounds.minDx) * profile.width * pxW) + 0.5;
          const ry = Math.floor((cy - cellBounds.minDy) * profile.height * pxH) + 0.5;
          const rw = Math.ceil(profile.width * pxW) - 1;
          const rh = Math.ceil(profile.height * pxH) - 1;

          ctx.save();
          if (activeTool === 'move-pattern' && movingTargetSlot === key) {
            ctx.fillStyle = 'rgba(217, 155, 38, 0.16)';
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeStyle = '#D99B26';
            ctx.lineWidth = 2;
          } else if (isCenter) {
            ctx.strokeStyle = 'rgba(217, 155, 38, 0.85)';
            ctx.lineWidth = 1.5;
          } else if (hasPat) {
            ctx.strokeStyle = 'rgba(96, 165, 250, 0.72)';
            ctx.lineWidth = 1.25;
          } else {
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
            ctx.lineWidth = 1;
          }
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.restore();
        }
      }
    }

    // Highlight active 8x8 tile cell on Tilemap profiles (SCREEN 2 / SCREEN 4)
    if (profile.constraintMode === 'tilemap_8x1') {
      const tx = activeTile.tx;
      const ty = activeTile.ty;
      if (tx >= 0 && tx < Math.floor(profile.width / 8) && ty >= 0 && ty < Math.floor(profile.height / 8)) {
        ctx.strokeStyle = 'rgba(217, 155, 38, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(
          Math.floor(tx * 8 * pxW) + 0.5,
          Math.floor(ty * 8 * pxH) + 0.5,
          Math.ceil(8 * pxW) - 1,
          Math.ceil(8 * pxH) - 1
        );
      }
    }

    // Tile row color-clash overlay (> 2 colors per 8x1 row)
    if (showClashOverlay && profile.constraintMode === 'tilemap_8x1' && clashes.length > 0) {
      ctx.strokeStyle = '#EF4444';
      ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
      ctx.lineWidth = 1;
      for (const cl of clashes) {
        const rx = cl.tileX * 8 * pxW;
        const ry = cl.absY * pxH;
        const rw = 8 * pxW;
        const rh = pxH;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, Math.max(1, rh - 1));
      }
    }

    // Active hovered pixel / row highlight for MSX2 Sprite Mode 2
    if (hovered && activeTool !== 'move-pattern') {
      const hvx = showMultiGrid ? hovered.x - cellBounds.minDx * profile.width : hovered.x;
      const hvy = showMultiGrid ? hovered.y - cellBounds.minDy * profile.height : hovered.y;
      if (hvx >= 0 && hvx < virtualW && hvy >= 0 && hvy < virtualH) {
        if (profile.constraintMode === 'sprite_mode2') {
          ctx.fillStyle = 'rgba(217, 155, 38, 0.08)';
          ctx.fillRect(0, Math.floor(hvy * pxH), drawW, Math.ceil(pxH));
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.floor(hvx * pxW) + 0.5,
          Math.floor(hvy * pxH) + 0.5,
          Math.max(2, Math.ceil(pxW) - 1),
          Math.max(2, Math.ceil(pxH) - 1)
        );
      }
    }

    // Symmetry guides
    if (mirrorH) {
      const cx = Math.round(drawW / 2) + 0.5;
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(94, 220, 180, 0.6)';
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, drawH);
      ctx.stroke();
      ctx.restore();
    }
    if (mirrorV) {
      const cy = Math.round(drawH / 2) + 0.5;
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(94, 220, 180, 0.6)';
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(drawW, cy);
      ctx.stroke();
      ctx.restore();
    }

    // Marquee selection
    const activeSel = previewSel || selection;
    if (activeSel && !floatingPaste) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        activeSel.x * pxW + 0.5,
        activeSel.y * pxH + 0.5,
        activeSel.w * pxW - 1,
        activeSel.h * pxH - 1
      );
      ctx.strokeStyle = '#D99B26';
      ctx.lineDashOffset = 3.5;
      ctx.strokeRect(
        activeSel.x * pxW + 0.5,
        activeSel.y * pxH + 0.5,
        activeSel.w * pxW - 1,
        activeSel.h * pxH - 1
      );
      ctx.restore();
    }

    // Floating paste outline
    if (floatingPaste && clipboard) {
      ctx.save();
      ctx.setLineDash([5, 3]);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        floatingPaste.x * pxW + 0.5,
        floatingPaste.y * pxH + 0.5,
        clipboard.width * pxW - 1,
        clipboard.height * pxH - 1
      );
      ctx.strokeStyle = '#60A5FA';
      ctx.lineDashOffset = 4;
      ctx.strokeRect(
        floatingPaste.x * pxW + 0.5,
        floatingPaste.y * pxH + 0.5,
        clipboard.width * pxW - 1,
        clipboard.height * pxH - 1
      );
      ctx.restore();
    }
  }, [
    composed,
    virtualComposed,
    virtualOccupied,
    virtualW,
    virtualH,
    drawW,
    drawH,
    zoom,
    palette,
    profile,
    isSprite,
    showMultiGrid,
    cellBounds,
    validAttached,
    activeTool,
    movingTargetSlot,
    showPixelGrid,
    showTileGrid,
    showClashOverlay,
    clashes,
    activeTile,
    hovered,
    mirrorH,
    mirrorV,
    selection,
    previewSel,
    previewPts,
    floatingPaste,
    clipboard,
  ]);

  const clientToPixel = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const canvas = canvasRef.current;
      if (!canvas) return [-1, -1];
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((clientX - rect.left) / rect.width) * virtualW);
      const y = Math.floor(((clientY - rect.top) / rect.height) * virtualH);
      return [x, y];
    },
    [virtualW, virtualH]
  );

  // Resolves a virtual pixel (vx, vy) to a multi-pattern cell + local coordinates
  const resolveVirtualCell = useCallback(
    (vx: number, vy: number): { key: string; dx: number; dy: number; lx: number; ly: number; patternId: string | null } | null => {
      if (vx < 0 || vx >= virtualW || vy < 0 || vy >= virtualH) return null;
      if (!showMultiGrid) {
        return { key: '0,0', dx: 0, dy: 0, lx: vx, ly: vy, patternId: null };
      }
      const dx = Math.floor(vx / profile.width) + cellBounds.minDx;
      const dy = Math.floor(vy / profile.height) + cellBounds.minDy;
      const lx = vx - (dx - cellBounds.minDx) * profile.width;
      const ly = vy - (dy - cellBounds.minDy) * profile.height;
      const key = `${dx},${dy}`;
      if (dx === 0 && dy === 0) {
        return { key, dx, dy, lx, ly, patternId: null };
      }
      const patId = validAttached[key];
      if (!patId) return null;
      return { key, dx, dy, lx, ly, patternId: patId };
    },
    [virtualW, virtualH, showMultiGrid, profile.width, profile.height, cellBounds, validAttached]
  );

  // Copy active marquee selection into memory clipboard
  const copySelection = useCallback((silent = false) => {
    if (!selection || !onSetClipboard) return null;
    const x0 = Math.max(0, Math.min(virtualW - 1, selection.x));
    const y0 = Math.max(0, Math.min(virtualH - 1, selection.y));
    const x1 = Math.max(x0 + 1, Math.min(virtualW, selection.x + selection.w));
    const y1 = Math.max(y0 + 1, Math.min(virtualH, selection.y + selection.h));
    const w = x1 - x0;
    const h = y1 - y0;
    const indices = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const vi = (y0 + y) * virtualW + (x0 + x);
        if (virtualOccupied && !virtualOccupied[vi]) {
          indices[y * w + x] = 0;
        } else {
          indices[y * w + x] = virtualComposed[vi];
        }
      }
    }

    onSetClipboard({
      width: w,
      height: h,
      indices,
      paletteHex: [...palette],
      transparentZero: isSprite,
      sourceMode: profile.constraintMode,
    });
    if (!silent) onNotify?.(`Copied ${w}×${h} selection`);
    return { x0, y0, x1, y1, w, h };
  }, [selection, onSetClipboard, virtualW, virtualH, virtualOccupied, virtualComposed, palette, isSprite, profile.constraintMode, onNotify]);

  // Cut active marquee selection (copy to clipboard and fill selection with secondary color)
  const cutSelection = useCallback(() => {
    if (!selection) return;
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (activeLayer?.locked) {
      onNotify?.('Active layer is locked');
      return;
    }

    const bounds = copySelection(true);
    if (!bounds) return;
    const { x0, y0, x1, y1, w, h } = bounds;

    onBeginStroke();
    const fillCol = secondaryColor;

    if (showMultiGrid && onApplyMultiPatternEdits) {
      const edits: PatternPixelEdit[] = [];
      const val = isTopDown ? fillCol & 0x0f : fillCol === 0 ? 0 : 1;
      for (let vy = y0; vy < y1; vy++) {
        for (let vx = x0; vx < x1; vx++) {
          const cell = resolveVirtualCell(vx, vy);
          if (!cell) continue;
          edits.push({
            patternId: cell.patternId,
            x: cell.lx,
            y: cell.ly,
            val,
            colorIdx: fillCol,
          });
        }
      }
      if (edits.length > 0) onApplyMultiPatternEdits(edits);
    } else {
      onUpdateActiveLayerPixels((buf, layer) => {
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            if (isBitmaskSprite) {
              if (fillCol === 0) {
                buf[y * profile.width + x] = 0;
              } else {
                buf[y * profile.width + x] = 1;
                if (profile.constraintMode === 'sprite_mode2') {
                  layer.rowColors[y] = fillCol & 0x0f;
                } else if (profile.constraintMode === 'sprite_mode1') {
                  layer.spriteColor = fillCol & 0x0f;
                }
              }
            } else if (isTopDown) {
              buf[y * profile.width + x] = fillCol & 0x0f;
            } else if (strictTileMode && profile.constraintMode === 'tilemap_8x1') {
              getEnforcedTileRowColorPixels(buf, profile.width, x, y, fillCol);
            } else {
              buf[y * profile.width + x] = fillCol;
            }
          }
        }
      });
    }

    onNotify?.(`Cut ${w}×${h} selection`);
  }, [
    selection,
    layers,
    activeLayerId,
    copySelection,
    onBeginStroke,
    secondaryColor,
    showMultiGrid,
    onApplyMultiPatternEdits,
    resolveVirtualCell,
    onUpdateActiveLayerPixels,
    isBitmaskSprite,
    isTopDown,
    strictTileMode,
    profile.width,
    profile.constraintMode,
    onNotify,
  ]);

  // Commit floating paste strictly enforcing target mode rules
  const commitPaste = useCallback(() => {
    if (!floatingPaste || !clipboard) return;
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (activeLayer?.locked) {
      onNotify?.('Active layer is locked');
      setFloatingPaste(null);
      return;
    }

    onBeginStroke();

    if (showMultiGrid && onApplyMultiPatternEdits) {
      const remap = buildPasteRemap(clipboard, palette, profile.constraintMode);
      const edits: PatternPixelEdit[] = [];
      const rowColorCounts = new Map<string, Map<number, number>>();

      for (let sy = 0; sy < clipboard.height; sy++) {
        const vy = floatingPaste.y + sy;
        for (let sx = 0; sx < clipboard.width; sx++) {
          const vx = floatingPaste.x + sx;
          const cell = resolveVirtualCell(vx, vy);
          if (!cell) continue;
          const mapped = remap[clipboard.indices[sy * clipboard.width + sx]];
          if (mapped < 0) continue;
          const colorIdx = mapped & 0x0f;
          if (profile.constraintMode === 'sprite_mode2') {
            const key = `${cell.patternId ?? 'center'}:${cell.ly}`;
            let rc = rowColorCounts.get(key);
            if (!rc) {
              rc = new Map<number, number>();
              rowColorCounts.set(key, rc);
            }
            rc.set(colorIdx, (rc.get(colorIdx) || 0) + 1);
          }
          edits.push({
            patternId: cell.patternId,
            x: cell.lx,
            y: cell.ly,
            val: isTopDown ? colorIdx : 1,
            colorIdx,
          });
        }
      }

      if (profile.constraintMode === 'sprite_mode2') {
        const dominantByRow = new Map<string, number>();
        rowColorCounts.forEach((counts, key) => {
          const best = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
          if (best) dominantByRow.set(key, best[0]);
        });
        for (const ed of edits) {
          const key = `${ed.patternId ?? 'center'}:${ed.y}`;
          const dom = dominantByRow.get(key);
          if (dom !== undefined) ed.colorIdx = dom;
        }
      }

      if (edits.length > 0) {
        onApplyMultiPatternEdits(edits);
      }
    } else {
      onUpdateActiveLayerPixels((buf, layer) => {
        const res = computeConstrainedPaste(
          clipboard,
          floatingPaste.x,
          floatingPaste.y,
          buf,
          buf,
          profile.width,
          profile.height,
          profile.constraintMode,
          strictTileMode,
          palette,
          layer.rowColors,
          layer.spriteColor
        );
        buf.set(res.pixels);
        if (profile.constraintMode === 'sprite_mode2') {
          res.rowColorUpdates.forEach((col, y) => {
            layer.rowColors[y] = col;
          });
        } else if (profile.constraintMode === 'sprite_mode1' && res.spriteColorUpdate !== null) {
          layer.spriteColor = res.spriteColorUpdate;
        }
      });
    }

    const sx = Math.max(0, Math.min(virtualW - 1, floatingPaste.x));
    const sy = Math.max(0, Math.min(virtualH - 1, floatingPaste.y));
    const ex = Math.max(sx + 1, Math.min(virtualW, floatingPaste.x + clipboard.width));
    const ey = Math.max(sy + 1, Math.min(virtualH, floatingPaste.y + clipboard.height));
    onChangeSelection({ x: sx, y: sy, w: ex - sx, h: ey - sy });
    setFloatingPaste(null);
    onNotify?.(`Pasted ${clipboard.width}×${clipboard.height}`);
  }, [
    floatingPaste,
    clipboard,
    layers,
    activeLayerId,
    onBeginStroke,
    showMultiGrid,
    onApplyMultiPatternEdits,
    palette,
    profile.constraintMode,
    profile.width,
    profile.height,
    resolveVirtualCell,
    isTopDown,
    onUpdateActiveLayerPixels,
    strictTileMode,
    virtualW,
    virtualH,
    onChangeSelection,
    onNotify,
  ]);

  // Begin interactive floating paste from clipboard
  const beginPaste = useCallback(() => {
    if (!clipboard) {
      onNotify?.('Nothing copied — select an area with M and press Ctrl+C');
      return;
    }
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (activeLayer?.locked) {
      onNotify?.('Active layer is locked');
      return;
    }
    if (floatingPaste) {
      commitPaste();
    }

    let x = 0;
    let y = 0;
    if (selection) {
      x = selection.x;
      y = selection.y;
    } else if (hovered) {
      const hvx = showMultiGrid ? hovered.x - cellBounds.minDx * profile.width : hovered.x;
      const hvy = showMultiGrid ? hovered.y - cellBounds.minDy * profile.height : hovered.y;
      x = Math.round(hvx - clipboard.width / 2);
      y = Math.round(hvy - clipboard.height / 2);
    } else {
      x = Math.floor((virtualW - clipboard.width) / 2);
      y = Math.floor((virtualH - clipboard.height) / 2);
    }

    // Clamp cleanly when clipboard fits inside the editing area
    if (clipboard.width <= virtualW) {
      x = Math.max(0, Math.min(virtualW - clipboard.width, x));
    }
    if (clipboard.height <= virtualH) {
      y = Math.max(0, Math.min(virtualH - clipboard.height, y));
    }

    setFloatingPaste({ x, y });
  }, [clipboard, layers, activeLayerId, floatingPaste, commitPaste, selection, hovered, showMultiGrid, cellBounds, profile.width, profile.height, virtualW, virtualH, onNotify]);

  // Keyboard shortcuts for Copy (Ctrl/Cmd+C), Paste (Ctrl/Cmd+V), and floating paste controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputFocused(e.target)) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        const textSel = window.getSelection()?.toString();
        if (!textSel && selection) {
          e.preventDefault();
          copySelection();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'x') {
        const textSel = window.getSelection()?.toString();
        if (!textSel && selection) {
          e.preventDefault();
          cutSelection();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        if (clipboard) {
          e.preventDefault();
          beginPaste();
        } else {
          onNotify?.('Nothing copied — select an area with M and press Ctrl+C');
        }
        return;
      }

      if (!floatingPaste) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        commitPaste();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setFloatingPaste(null);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 4 : 1;
        setFloatingPaste((prev) => {
          if (!prev) return prev;
          return {
            x: prev.x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0),
            y: prev.y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0),
          };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selection, clipboard, floatingPaste, copySelection, cutSelection, beginPaste, commitPaste, onNotify]);

  const expandMirror = useCallback(
    (pts: [number, number][]): [number, number][] => {
      const out: [number, number][] = [];
      for (const [x, y] of pts) {
        out.push([x, y]);
        if (mirrorH) out.push([virtualW - 1 - x, y]);
        if (mirrorV) out.push([x, virtualH - 1 - y]);
        if (mirrorH && mirrorV) out.push([virtualW - 1 - x, virtualH - 1 - y]);
      }
      return out;
    },
    [mirrorH, mirrorV, virtualW, virtualH]
  );

  const paintPoints = useCallback(
    (pts: [number, number][], colorIdx: number, isEraser: boolean) => {
      const expanded = expandMirror(pts);
      const offsets = activeTool === 'pencil' || activeTool === 'eraser'
        ? getBrushOffsets(isSprite ? 1 : brushSize)
        : [[0, 0] as [number, number]];

      if (showMultiGrid && onApplyMultiPatternEdits) {
        const edits: PatternPixelEdit[] = [];
        const val = isEraser || colorIdx === 0 ? 0 : isTopDown ? colorIdx & 0x0f : 1;
        for (const [bx, by] of expanded) {
          for (const [dx, dy] of offsets) {
            const cell = resolveVirtualCell(bx + dx, by + dy);
            if (!cell) continue;
            edits.push({
              patternId: cell.patternId,
              x: cell.lx,
              y: cell.ly,
              val,
              colorIdx,
            });
          }
        }
        if (edits.length > 0) onApplyMultiPatternEdits(edits);
        return;
      }

      onUpdateActiveLayerPixels((buf, layer) => {
        for (const [bx, by] of expanded) {
          for (const [dx, dy] of offsets) {
            const x = bx + dx;
            const y = by + dy;
            if (x < 0 || x >= profile.width || y < 0 || y >= profile.height) continue;

            if (isBitmaskSprite) {
              // Mode 1/2 sprites store binary bitmask (1 = on, 0 = transparent)
              if (isEraser || colorIdx === 0) {
                buf[y * profile.width + x] = 0;
              } else {
                buf[y * profile.width + x] = 1;
                // In MSX2 Mode 2, painting on a row updates that row's color index to match the active brush!
                if (profile.constraintMode === 'sprite_mode2') {
                  layer.rowColors[y] = colorIdx & 0x0f;
                } else if (profile.constraintMode === 'sprite_mode1') {
                  layer.spriteColor = colorIdx & 0x0f;
                }
              }
            } else if (isTopDown) {
              // Top-Down sprites allow all 16 colors (0 = transparent, 1..15) anywhere with no live checking
              buf[y * profile.width + x] = isEraser ? 0 : colorIdx & 0x0f;
            } else {
              if (strictTileMode && profile.constraintMode === 'tilemap_8x1') {
                getEnforcedTileRowColorPixels(buf, profile.width, x, y, colorIdx);
              } else {
                buf[y * profile.width + x] = colorIdx;
              }
            }
          }
        }
      });
    },
    [
      onUpdateActiveLayerPixels,
      onApplyMultiPatternEdits,
      showMultiGrid,
      resolveVirtualCell,
      expandMirror,
      activeTool,
      isSprite,
      isBitmaskSprite,
      isTopDown,
      brushSize,
      profile.width,
      profile.height,
      profile.constraintMode,
      strictTileMode,
    ]
  );

  const clientToMoveSlot = useCallback(
    (clientX: number, clientY: number): string | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const vx = Math.floor(((clientX - rect.left) / rect.width) * virtualW);
      const vy = Math.floor(((clientY - rect.top) / rect.height) * virtualH);
      const dx = Math.floor(vx / profile.width) + cellBounds.minDx;
      const dy = Math.floor(vy / profile.height) + cellBounds.minDy;
      if (dx < -1 || dx > 1 || dy < -1 || dy > 1) return null;
      return `${dx},${dy}`;
    },
    [virtualW, virtualH, profile.width, profile.height, cellBounds]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow right click without context menu
    if (e.button === 2) {
      e.preventDefault();
    }

    const isPan = e.button === 1 || isSpaceHeld;
    const isRight = e.button === 2;

    if (isPan) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        ...dragStateRef.current,
        active: true,
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: e.currentTarget.scrollLeft,
        startPanY: e.currentTarget.scrollTop,
      };
      return;
    }

    // Move Pattern tool (drag attached neighbor patterns to rearrange, swap, or drag outside to detach)
    if (activeTool === 'move-pattern' && isMultiPattern && !isRight) {
      const slotKey = clientToMoveSlot(e.clientX, e.clientY);
      if (slotKey && slotKey !== '0,0' && validAttached[slotKey]) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStateRef.current = {
          ...dragStateRef.current,
          active: true,
          mode: 'move-pattern',
          moveFromKey: slotKey,
        };
        setMovingFromSlot(slotKey);
        setMovingTargetSlot(slotKey);
      }
      return;
    }

    const [px, py] = clientToPixel(e.clientX, e.clientY);

    // Interactive floating paste: drag inside to move, click outside to commit
    if (floatingPaste && clipboard && !isRight) {
      const inside =
        px >= floatingPaste.x &&
        px < floatingPaste.x + clipboard.width &&
        py >= floatingPaste.y &&
        py < floatingPaste.y + clipboard.height;
      if (inside) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStateRef.current = {
          ...dragStateRef.current,
          active: true,
          mode: 'move-paste',
          startPx: px,
          startPy: py,
          pasteOriginX: floatingPaste.x,
          pasteOriginY: floatingPaste.y,
        };
      } else {
        commitPaste();
      }
      return;
    }

    if (px < 0 || px >= virtualW || py < 0 || py >= virtualH) return;

    // Update active 8x8 tile cell on click for tilemap inspector
    if (profile.constraintMode === 'tilemap_8x1') {
      onSelectTile(Math.floor(px / 8), Math.floor(py / 8));
    }

    // Tile stamp paste shortcut
    if (stampMode && profile.constraintMode === 'tilemap_8x1' && !isRight) {
      onBeginStroke();
      const tx = Math.floor(px / 8) * 8;
      const ty = Math.floor(py / 8) * 8;
      onUpdateActiveLayerPixels((buf) => {
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const dx = tx + c;
            const dy = ty + r;
            if (dx < profile.width && dy < profile.height) {
              buf[dy * profile.width + dx] = stampMode[r * 8 + c];
            }
          }
        }
      });
      return;
    }

    // Alt-click or Eyedropper picks color from any occupied cell
    if (activeTool === 'eyedropper' || e.altKey) {
      if (virtualOccupied && !virtualOccupied[py * virtualW + px]) return;
      const idx = virtualComposed[py * virtualW + px];
      onPickColor(idx, isRight);
      return;
    }

    const activeLayer = layers.find((l) => l.id === activeLayerId);
    if (activeLayer?.locked && activeTool !== 'select') return;

    const colorToUse = activeTool === 'eraser' ? 0 : isRight ? secondaryColor : primaryColor;

    if (activeTool === 'fill') {
      if (showMultiGrid && onApplyMultiPatternEdits) {
        const startCell = resolveVirtualCell(px, py);
        if (!startCell) return;
        const startVal = isTopDown
          ? virtualComposed[py * virtualW + px] & 0x0f
          : virtualComposed[py * virtualW + px] !== 0
          ? 1
          : 0;
        const newVal = isTopDown
          ? isRight
            ? 0
            : colorToUse & 0x0f
          : isRight || colorToUse === 0
          ? 0
          : 1;
        if (startVal === newVal) return;

        // BFS across occupied cells so flood fill flows seamlessly across attached 16x16 patterns!
        const visited = new Uint8Array(virtualW * virtualH);
        const queue: [number, number][] = [[px, py]];
        visited[py * virtualW + px] = 1;
        const edits: PatternPixelEdit[] = [];

        while (queue.length > 0) {
          const [cx, cy] = queue.pop()!;
          const cell = resolveVirtualCell(cx, cy);
          if (!cell) continue;
          const idx = cy * virtualW + cx;
          const curVal = isTopDown
            ? virtualComposed[idx] & 0x0f
            : virtualComposed[idx] !== 0
            ? 1
            : 0;
          if (curVal !== startVal) continue;
          edits.push({ patternId: cell.patternId, x: cell.lx, y: cell.ly, val: newVal, colorIdx: colorToUse });
          const neighbors: [number, number][] = [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1],
          ];
          for (const [nx, ny] of neighbors) {
            if (nx < 0 || nx >= virtualW || ny < 0 || ny >= virtualH) continue;
            const ni = ny * virtualW + nx;
            if (visited[ni] || !virtualOccupied || !virtualOccupied[ni]) continue;
            visited[ni] = 1;
            queue.push([nx, ny]);
          }
        }
        if (edits.length > 0) {
          onBeginStroke();
          onApplyMultiPatternEdits(edits);
        }
        return;
      }

      onBeginStroke();
      if (isBitmaskSprite) {
        onUpdateActiveLayerPixels((buf, layer) => {
          const val = isRight ? 0 : colorToUse === 0 ? 0 : 1;
          floodFill(buf, profile.width, profile.height, px, py, val);
          if (profile.constraintMode === 'sprite_mode2' && val === 1) {
            // Apply color to all rows that got filled
            for (let y = 0; y < profile.height; y++) {
              if (buf[y * profile.width + px] === 1) {
                layer.rowColors[y] = colorToUse & 0x0f;
              }
            }
          }
        });
      } else {
        onUpdateActiveLayerPixels((buf) => {
          const fillCol = isTopDown && isRight ? 0 : colorToUse & (isTopDown ? 0x0f : 0xff);
          floodFill(buf, profile.width, profile.height, px, py, fillCol);
        });
      }
      return;
    }

    // Ignore clicks on empty surrounding slots in multi-pattern mode
    if (showMultiGrid && !resolveVirtualCell(px, py)) return;

    e.currentTarget.setPointerCapture(e.pointerId);

    if (activeTool === 'select') {
      dragStateRef.current = {
        ...dragStateRef.current,
        active: true,
        mode: 'select',
        isRightButton: isRight,
        startPx: px,
        startPy: py,
        lastPx: px,
        lastPy: py,
        colorToUse,
        strokeStarted: false,
      };
      setPreviewSel({ x: px, y: py, w: 1, h: 1 });
      return;
    }

    if (activeTool === 'line' || activeTool === 'rect' || activeTool === 'circle') {
      dragStateRef.current = {
        ...dragStateRef.current,
        active: true,
        mode: 'shape',
        isRightButton: isRight,
        startPx: px,
        startPy: py,
        lastPx: px,
        lastPy: py,
        colorToUse,
        strokeStarted: false,
      };
      setPreviewPts(expandMirror([[px, py]]));
      return;
    }

    // Continuous freehand stroke
    onBeginStroke();
    dragStateRef.current = {
      ...dragStateRef.current,
      active: true,
      mode: 'draw',
      isRightButton: isRight,
      startPx: px,
      startPy: py,
      lastPx: px,
      lastPy: py,
      colorToUse,
      strokeStarted: true,
    };

    paintPoints([[px, py]], colorToUse, activeTool === 'eraser');
  };

  const updateHoverInfo = useCallback(
    (vx: number, vy: number) => {
      if (vx < 0 || vx >= virtualW || vy < 0 || vy >= virtualH) {
        setHovered(null);
        onHoverRowChange?.(null);
        return;
      }
      if (virtualOccupied && !virtualOccupied[vy * virtualW + vx]) {
        setHovered(null);
        onHoverRowChange?.(null);
        return;
      }
      const idx = virtualComposed[vy * virtualW + vx];
      const worldX = showMultiGrid ? vx + cellBounds.minDx * profile.width : vx;
      const worldY = showMultiGrid ? vy + cellBounds.minDy * profile.height : vy;
      const info: HoveredPixelInfo = {
        x: worldX,
        y: worldY,
        index: idx,
        hex: palette[idx] || '#000000',
        tileX: Math.floor(vx / 8),
        tileY: Math.floor(vy / 8),
        rowInTile: vy & 7,
      };
      if (profile.constraintMode === 'sprite_mode2' && worldX >= 0 && worldX < profile.width && worldY >= 0 && worldY < profile.height) {
        info.stack = getSpriteMode2PixelTrace(layers, profile.width, worldX, worldY);
      }
      setHovered(info);
      onHoverRowChange?.(worldY >= 0 && worldY < profile.height ? worldY : null);
    },
    [virtualComposed, virtualOccupied, virtualW, virtualH, showMultiGrid, cellBounds, layers, palette, profile.width, profile.height, profile.constraintMode, onHoverRowChange]
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;

    if (drag.active && drag.mode === 'pan') {
      e.currentTarget.scrollLeft = drag.startPanX - (e.clientX - drag.startClientX);
      e.currentTarget.scrollTop = drag.startPanY - (e.clientY - drag.startClientY);
      return;
    }

    if (drag.active && drag.mode === 'move-pattern') {
      setMovingTargetSlot(clientToMoveSlot(e.clientX, e.clientY));
      return;
    }

    const [px, py] = clientToPixel(e.clientX, e.clientY);
    updateHoverInfo(px, py);

    if (!drag.active) return;

    if (drag.mode === 'move-paste') {
      setFloatingPaste({
        x: drag.pasteOriginX + (px - drag.startPx),
        y: drag.pasteOriginY + (py - drag.startPy),
      });
      return;
    }

    if (drag.mode === 'select') {
      const clampedX = Math.max(0, Math.min(virtualW - 1, px));
      const clampedY = Math.max(0, Math.min(virtualH - 1, py));
      const x = Math.min(drag.startPx, clampedX);
      const y = Math.min(drag.startPy, clampedY);
      setPreviewSel({
        x,
        y,
        w: Math.abs(clampedX - drag.startPx) + 1,
        h: Math.abs(clampedY - drag.startPy) + 1,
      });
      return;
    }

    if (drag.mode === 'shape') {
      const clampedX = Math.max(0, Math.min(virtualW - 1, px));
      const clampedY = Math.max(0, Math.min(virtualH - 1, py));
      let pts: [number, number][] = [];
      if (activeTool === 'line') {
        pts = getBresenhamLine(drag.startPx, drag.startPy, clampedX, clampedY);
      } else if (activeTool === 'rect') {
        pts = getRectPoints(drag.startPx, drag.startPy, clampedX, clampedY, shapeFilled);
      } else if (activeTool === 'circle') {
        pts = getEllipsePoints(drag.startPx, drag.startPy, clampedX, clampedY, shapeFilled);
      }
      setPreviewPts(expandMirror(pts));
      drag.lastPx = clampedX;
      drag.lastPy = clampedY;
      return;
    }

    if (drag.mode === 'draw' && (px !== drag.lastPx || py !== drag.lastPy)) {
      const line = getBresenhamLine(drag.lastPx, drag.lastPy, px, py);
      paintPoints(line, drag.colorToUse, activeTool === 'eraser');
      drag.lastPx = px;
      drag.lastPy = py;
    }
  };

  const handlePointerUp = () => {
    const drag = dragStateRef.current;
    if (!drag.active) return;

    if (drag.mode === 'move-pattern' && drag.moveFromKey) {
      const fromKey = drag.moveFromKey;
      const toKey = movingTargetSlot;
      if (toKey === null) {
        onDetachPattern?.(fromKey);
      } else if (toKey && toKey !== fromKey) {
        onMoveAttachedPattern?.(fromKey, toKey);
      }
      setMovingFromSlot(null);
      setMovingTargetSlot(undefined);
      drag.moveFromKey = null;
    } else if (drag.mode === 'select' && previewSel) {
      onChangeSelection(previewSel);
      setPreviewSel(null);
    } else if (drag.mode === 'shape' && previewPts) {
      onBeginStroke();
      paintPoints(
        previewPts,
        drag.colorToUse,
        drag.colorToUse === 0 && isSprite
      );
      setPreviewPts(null);
    }

    drag.active = false;
  };

  // Non-passive wheel listener so scrollbars scroll naturally when Pinch/Scroll Zoom is disabled,
  // and trackpad pinch (ctrl/meta + wheel) never triggers automatic zoom by default.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!pinchZoomEnabled) {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
        }
        return;
      }
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.25 : 0.8;
      setZoom((prev) => {
        const next = Math.max(1, Math.min(48, prev * factor));
        return next < 4 ? Math.round(next * 2) / 2 : Math.round(next);
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pinchZoomEnabled]);

  const hoveredInsidePaste = Boolean(
    floatingPaste &&
      clipboard &&
      hovered &&
      (() => {
        const hvx = showMultiGrid ? hovered.x - cellBounds.minDx * profile.width : hovered.x;
        const hvy = showMultiGrid ? hovered.y - cellBounds.minDy * profile.height : hovered.y;
        return (
          hvx >= floatingPaste.x &&
          hvx < floatingPaste.x + clipboard.width &&
          hvy >= floatingPaste.y &&
          hvy < floatingPaste.y + clipboard.height
        );
      })()
  );

  const cursorClass = isSpaceHeld
    ? 'cursor-grab active:cursor-grabbing'
    : floatingPaste
    ? hoveredInsidePaste
      ? 'cursor-move'
      : 'cursor-default'
    : activeTool === 'move-pattern'
    ? movingFromSlot
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : activeTool === 'eyedropper'
    ? 'cursor-crosshair'
    : stampMode
    ? 'cursor-copy'
    : 'cursor-crosshair';

  const activeLayerObj = layers.find((l) => l.id === activeLayerId);
  const centerPatEntry = activeLayerObj?.patternId ? patternMap.get(activeLayerObj.patternId) : undefined;
  const showPoolDropOverlay = isMultiPattern && isExternalPoolDrag;

  const screen8Levels =
    hovered && profile.paletteType === 'msx2_rgb332'
      ? grb332IndexToLevels(hovered.index)
      : null;

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-[#111317] relative overflow-hidden">
      {/* Contextual canvas top strip */}
      <div className="h-10 shrink-0 px-4 border-b border-[#2A2F38] bg-[#15181D] flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 min-w-0 truncate text-[#9AA4B2]">
          <span className="font-medium text-[#E6EAF0] whitespace-nowrap">{profile.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            {profile.width}×{profile.height}
          </span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{profile.maxColors} colors</span>
          {profile.constraintMode === 'tilemap_8x1' && clashes.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#F87171] font-mono tabular-nums whitespace-nowrap">
                {clashes.length} row clash{clashes.length === 1 ? '' : 'es'}
              </span>
            </>
          )}
          {stampMode && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onClearStamp}
                className="text-[#D99B26] hover:underline whitespace-nowrap"
              >
                Stamp active (click to exit)
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isWidePixel && (
            <button
              type="button"
              onClick={onToggleCrtAspect}
              className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                crtAspect
                  ? 'bg-[#D99B26]/20 text-[#D99B26] border border-[#D99B26]/40'
                  : 'bg-[#20242B] text-[#9AA4B2] hover:text-[#E6EAF0] border border-[#2A2F38]'
              }`}
              title="Toggle authentic MSX 512×212 rectangular pixel aspect ratio"
            >
              CRT 2:1
            </button>
          )}

          <div className="flex items-center gap-0.5 bg-[#20242B] border border-[#2A2F38] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, z < 4 ? z - 0.5 : Math.floor(z * 0.8)))}
              aria-label="Zoom out"
              className="w-6 h-6 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#2A2F38]"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-11 text-center font-mono tabular-nums text-[11px] text-[#E6EAF0]">
              {Math.round(zoom * 10) / 10}×
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(48, z < 4 ? z + 0.5 : Math.ceil(z * 1.25)))}
              aria-label="Zoom in"
              className="w-6 h-6 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#2A2F38]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={togglePinchZoom}
            aria-pressed={pinchZoomEnabled}
            className={`h-7 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap border ${
              pinchZoomEnabled
                ? 'bg-[#D99B26]/20 text-[#D99B26] border-[#D99B26]/40'
                : 'bg-[#20242B] text-[#8B95A5] hover:text-[#E6EAF0] border-[#2A2F38]'
            }`}
            title={
              pinchZoomEnabled
                ? 'Pinch / scroll zoom enabled (click to disable)'
                : 'Pinch / scroll zoom disabled (click to enable)'
            }
          >
            Pinch Zoom
          </button>

          <button
            type="button"
            onClick={fitToScreen}
            title="Fit canvas to viewport (0)"
            aria-label="Fit canvas"
            className="h-7 px-2 rounded-md bg-[#20242B] border border-[#2A2F38] text-[#9AA4B2] hover:text-[#E6EAF0] flex items-center gap-1 text-[11px] whitespace-nowrap"
          >
            <Maximize2 className="w-3 h-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Interactive pixel canvas well with automatic H/V scrollbars when overflowing */}
      <div
        className="flex-1 relative min-h-0 overflow-hidden"
        onDragOver={(e) => {
          if (!isMultiPattern) return;
          if (
            e.dataTransfer.types.includes('application/x-rasterlab-pattern') ||
            Boolean(draggingPoolPatternId)
          ) {
            e.preventDefault();
            if (!isExternalPoolDrag) setIsExternalPoolDrag(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsExternalPoolDrag(false);
            setDropHoverSlot(null);
          }
        }}
        onDrop={(e) => {
          if (!isMultiPattern) return;
          e.preventDefault();
          setIsExternalPoolDrag(false);
          setDropHoverSlot(null);
          onClearPoolDrag?.();
        }}
      >
        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHovered(null);
            onHoverRowChange?.(null);
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`w-full h-full overflow-auto studio-scroll flex p-6 ${cursorClass}`}
        >
          <div
            className={`relative m-auto shrink-0 ${showMultiGrid ? '' : 'shadow-[0_18px_50px_rgba(0,0,0,0.55)] ring-1 ring-[#2A2F38]'}`}
          >
            <canvas
              ref={canvasRef}
              className="pixel-canvas block"
              style={{ width: drawW, height: drawH }}
            />

            {/* Per-cell labels and detach controls in multi-pattern mode */}
            {showMultiGrid && (
              <div className="pointer-events-none absolute inset-0">
                {Array.from({ length: cellBounds.rows }, (_, ri) => cellBounds.minDy + ri).map((cy) =>
                  Array.from({ length: cellBounds.cols }, (_, ci) => cellBounds.minDx + ci).map((cx) => {
                    const isCenter = cx === 0 && cy === 0;
                    const key = `${cx},${cy}`;
                    const patId = validAttached[key];
                    const hasPat = isCenter || Boolean(patId);
                    if (!hasPat) return null;
                    const entry = isCenter ? centerPatEntry : patId ? patternMap.get(patId) : undefined;
                    const left = (cx - cellBounds.minDx) * profile.width * zoom;
                    const top = (cy - cellBounds.minDy) * profile.height * zoom * aspectScaleY;
                    const cellW = profile.width * zoom;
                    const isBeingMoved = movingFromSlot === key;

                    return (
                      <div
                        key={key}
                        style={{ left, top, width: cellW }}
                        className={`absolute flex items-center justify-between px-1 pt-0.5 transition-opacity ${
                          isBeingMoved ? 'opacity-40' : 'opacity-100'
                        }`}
                      >
                        <span
                          className={`px-1 py-0 rounded text-[9px] font-mono tabular-nums leading-tight ${
                            isCenter
                              ? 'bg-[#D99B26]/90 text-[#111317] font-semibold'
                              : 'bg-[#111317]/85 text-[#93C5FD] border border-[#60A5FA]/40'
                          }`}
                        >
                          {entry ? `#${entry.index.toString().padStart(2, '0')}` : 'Active'}
                        </span>

                        {!isCenter && activeTool === 'move-pattern' && onDetachPattern && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDetachPattern(key);
                            }}
                            title="Detach pattern from editing area"
                            aria-label="Detach pattern"
                            className="pointer-events-auto w-4 h-4 rounded bg-[#111317]/90 border border-[#3E4654] text-[#C6CDD8] hover:text-[#F87171] hover:border-[#F87171]/60 flex items-center justify-center"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>

        {/* Detach indicator banner when dragging an attached neighbor outside the 3x3 grid */}
        {activeTool === 'move-pattern' && movingFromSlot && movingTargetSlot === null && (
          <div className="pointer-events-none fixed left-1/2 top-16 -translate-x-1/2 z-30 px-3 py-1.5 rounded-md bg-[#7F1D1D]/95 border border-[#EF4444] text-[11px] font-medium text-[#FEE2E2] shadow-lg">
            Release outside the 3×3 grid to detach
          </div>
        )}

        {/* Centered 3x3 HTML5 drop zone overlay while dragging a pattern from Pattern Pool */}
        {showPoolDropOverlay && (
          <div
            className="absolute inset-0 z-20 bg-[#111317]/70 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 p-4"
            onDragOver={(e) => e.preventDefault()}
          >
            <div className="text-[11px] font-medium text-[#E6EAF0] tracking-wide">
              Drop pattern into one of the 8 slots around the active sprite
            </div>
            <div className="grid grid-cols-3 gap-2 w-[264px] h-[264px]">
              {[-1, 0, 1].map((dy) =>
                [-1, 0, 1].map((dx) => {
                  const key = `${dx},${dy}`;
                  const isCenter = dx === 0 && dy === 0;
                  if (isCenter) {
                    return (
                      <div
                        key={key}
                        className="rounded-md border-2 border-[#D99B26] bg-[#D99B26]/15 flex flex-col items-center justify-center gap-0.5 text-center p-1"
                      >
                        <span className="text-[10px] font-semibold text-[#D99B26]">ACTIVE</span>
                        <span className="text-[11px] font-mono text-[#E6EAF0]">
                          {centerPatEntry ? `#${centerPatEntry.index.toString().padStart(2, '0')}` : '00'}
                        </span>
                      </div>
                    );
                  }
                  const existingPatId = validAttached[key];
                  const existingEntry = existingPatId ? patternMap.get(existingPatId) : undefined;
                  const slotMeta = NEIGHBOR_SLOTS.find((s) => s.key === key)!;
                  const isHover = dropHoverSlot === key;
                  return (
                    <div
                      key={key}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = 'copy';
                        if (dropHoverSlot !== key) setDropHoverSlot(key);
                      }}
                      onDragLeave={() => {
                        if (dropHoverSlot === key) setDropHoverSlot(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const patId =
                          e.dataTransfer.getData('application/x-rasterlab-pattern') ||
                          draggingPoolPatternId;
                        setDropHoverSlot(null);
                        setIsExternalPoolDrag(false);
                        onClearPoolDrag?.();
                        if (patId && onAttachPattern) {
                          onAttachPattern(key, patId);
                        }
                      }}
                      className={`rounded-md border-2 border-dashed flex flex-col items-center justify-center gap-0.5 text-center p-1 transition-all ${
                        isHover
                          ? 'border-[#D99B26] bg-[#D99B26]/25 scale-[1.03] text-[#E6EAF0]'
                          : existingEntry
                          ? 'border-[#60A5FA]/70 bg-[#1B2533]/85 text-[#93C5FD]'
                          : 'border-[#3E4654] bg-[#181B20]/90 text-[#8B95A5]'
                      }`}
                    >
                      <span className="text-[10px] font-mono">{slotMeta.label}</span>
                      <span className="text-[10px] font-medium">
                        {existingEntry
                          ? `#${existingEntry.index.toString().padStart(2, '0')}`
                          : '+ Drop'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Quiet bottom coordinate & hardware pixel inspector strip */}
      <div className="h-9 shrink-0 px-4 border-t border-[#2A2F38] bg-[#15181D] flex items-center justify-between gap-4 text-[11px] text-[#9AA4B2] font-mono tabular-nums overflow-x-auto">
        <div className="flex items-center gap-3 whitespace-nowrap">
          {hovered ? (
            <>
              <span>
                XY <strong className="text-[#E6EAF0] font-medium">{hovered.x},{hovered.y}</strong>
              </span>
              <span aria-hidden="true" className="text-[#3A4250]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-3 h-3 rounded-[2px] border border-white/20"
                  style={{ backgroundColor: hovered.hex }}
                />
                <strong className="text-[#E6EAF0] font-medium">#{hovered.index}</strong>
                <span>{formatHexByte(hovered.index)}</span>
                <span className="text-[#6F7A8A]">{hovered.hex}</span>
              </span>
              {screen8Levels && (
                <>
                  <span aria-hidden="true" className="text-[#3A4250]">·</span>
                  <span>
                    GRB {screen8Levels.g}:{screen8Levels.r}:{screen8Levels.b} ({formatBinaryByte(hovered.index)})
                  </span>
                </>
              )}
              {profile.constraintMode === 'tilemap_8x1' && (
                <>
                  <span aria-hidden="true" className="text-[#3A4250]">·</span>
                  <span>
                    Tile {hovered.tileX},{hovered.tileY} · Row {hovered.rowInTile}
                  </span>
                </>
              )}
              {profile.constraintMode === 'sprite_mode2' && hovered.stack && (
                <>
                  <span aria-hidden="true" className="text-[#3A4250]">·</span>
                  <span className="text-[#D99B26]">
                    {hovered.stack
                      .filter((s) => s.opaque)
                      .map((s) => `${s.cc ? '|' : ''}${s.color}`)
                      .join(' ') || 'transparent'}{' '}
                    {hovered.stack.some((s) => s.opaque) ? `→ ${hovered.index}` : ''}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="font-sans text-[#6F7A8A]">
              {activeTool === 'move-pattern'
                ? 'Drag attached patterns to move/swap · Drag outside grid or click × to detach'
                : isMultiPattern
                ? 'Drag patterns from pool onto canvas to edit together · Right-click paints secondary · Space+drag pans'
                : pinchZoomEnabled
                ? 'Left-click paints primary · Right-click paints secondary · Scroll/pinch zooms · Space+drag pans'
                : 'Left-click paints primary · Right-click paints secondary · Scroll pans · Space+drag pans'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 whitespace-nowrap text-[#6F7A8A]">
          {floatingPaste && clipboard && (
            <div className="flex items-center gap-2 font-sans">
              <span className="text-[#60A5FA]">
                Paste {clipboard.width}×{clipboard.height}
              </span>
              <button
                type="button"
                onClick={commitPaste}
                className="text-[#D99B26] hover:underline font-medium"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => setFloatingPaste(null)}
                className="text-[#9AA4B2] hover:text-[#E6EAF0]"
              >
                Cancel
              </button>
            </div>
          )}
          {!floatingPaste && selection && (
            <button
              type="button"
              onClick={() => onChangeSelection(null)}
              className="text-[#D99B26] hover:underline font-sans"
            >
              Sel {selection.w}×{selection.h} (clear)
            </button>
          )}
          {profile.constraintMode === 'sprite_mode2' && hovered && (
            <button
              type="button"
              onClick={() => onUpdateSpriteRowColor(activeLayerId, hovered.y, primaryColor)}
              className="font-sans text-[#9AA4B2] hover:text-[#E6EAF0]"
            >
              Set row {hovered.y} to #{primaryColor}
            </button>
          )}
        </div>
      </div>
    </main>
  );
};

function isInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
