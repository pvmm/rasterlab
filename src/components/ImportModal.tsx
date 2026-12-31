import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Upload, X } from 'lucide-react';
import type { EditorProfile, SerializedProject } from '../types/editor';
import {
  DITHER_MODE_OPTIONS,
  detectNonEmptyChunks,
  quantizeImageRegionToPixels,
  quantizeImageToPixels,
  type DitherMode,
} from '../utils/exporters';
import { renderIndexedToRgba } from '../utils/pixelEngine';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  profile: EditorProfile;
  palette: string[];
  onApplyQuantizedPixels: (pixels: Uint8Array) => void;
  onImportTopDownChunks?: (
    chunks: { name: string; pixels: Uint8Array }[],
    assignFirstToActive: boolean
  ) => void;
  onImportProject: (project: SerializedProject) => void;
  onImportCustomProfile: (profile: EditorProfile) => void;
}

const CHUNK_SIZE = 16;

function parseKey(key: string): [number, number] {
  const [c, r] = key.split(',').map(Number);
  return [c, r];
}

function sortKeysRowMajor(keys: string[]): string[] {
  return [...keys].sort((a, b) => {
    const [ca, ra] = parseKey(a);
    const [cb, rb] = parseKey(b);
    return ra !== rb ? ra - rb : ca - cb;
  });
}

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  onClose,
  profile,
  palette,
  onApplyQuantizedPixels,
  onImportTopDownChunks,
  onImportProject,
  onImportCustomProfile,
}) => {
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [imageName, setImageName] = useState<string>('Sprite');
  const [ditherMode, setDitherMode] = useState<DitherMode>('bayer4');
  const [ditherStrength, setDitherStrength] = useState<number>(100);
  const [quantized, setQuantized] = useState<Uint8Array | null>(null);
  const [error, setError] = useState<string | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  // 16x16 chunk selector state (for Top-Down 16x16 sprite profile)
  const isTopDown16 =
    profile.constraintMode === 'sprite_topdown' &&
    profile.width === CHUNK_SIZE &&
    profile.height === CHUNK_SIZE;
  const isSprite = profile.category === 'sprite';

  const [importMode, setImportMode] = useState<'chunks' | 'fit'>('chunks');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [sheetZoom, setSheetZoom] = useState(2);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [freeChunks, setFreeChunks] = useState<{ id: string; x: number; y: number }[]>([]);
  const [activeFreeId, setActiveFreeId] = useState<string | null>(null);
  const freeBoxSeqRef = useRef(0);
  const dragModeRef = useRef<'add' | 'remove' | null>(null);
  const freeDragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    zoom: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);
  const sheetCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const nextFreeId = () => {
    freeBoxSeqRef.current += 1;
    return `free-${freeBoxSeqRef.current}`;
  };

  // Reset chunk mode cleanly whenever opening or switching profiles
  useEffect(() => {
    if (open) {
      setImportMode(isTopDown16 ? 'chunks' : 'fit');
    } else {
      dragModeRef.current = null;
      freeDragRef.current = null;
    }
  }, [open, isTopDown16]);

  // Window pointer tracking for grid drag-selection and free-box dragging
  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = freeDragRef.current;
      if (!drag) return;
      const dx = Math.round((e.clientX - drag.startClientX) / drag.zoom);
      const dy = Math.round((e.clientY - drag.startClientY) / drag.zoom);
      const nx = Math.max(drag.minX, Math.min(drag.maxX, drag.startX + dx));
      const ny = Math.max(drag.minY, Math.min(drag.maxY, drag.startY + dy));
      setFreeChunks((prev) =>
        prev.map((box) => (box.id === drag.id ? { ...box, x: nx, y: ny } : box))
      );
    };
    const endDrag = () => {
      dragModeRef.current = null;
      freeDragRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', endDrag);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', endDrag);
    };
  }, []);

  // Arrow-key nudging for the active free box (Shift = 4px)
  useEffect(() => {
    if (!open || !imageEl || !isTopDown16 || importMode !== 'chunks' || snapToGrid || !activeFreeId) {
      return;
    }
    const minX = -(CHUNK_SIZE - 1);
    const minY = -(CHUNK_SIZE - 1);
    const maxX = Math.max(0, imageEl.width - 1);
    const maxY = Math.max(0, imageEl.height - 1);
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const step = e.shiftKey ? 4 : 1;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;
      e.preventDefault();
      setFreeChunks((prev) =>
        prev.map((box) =>
          box.id === activeFreeId
            ? {
                ...box,
                x: Math.max(minX, Math.min(maxX, box.x + dx)),
                y: Math.max(minY, Math.min(maxY, box.y + dy)),
              }
            : box
        )
      );
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, imageEl, isTopDown16, importMode, snapToGrid, activeFreeId]);

  const gridCols = imageEl
    ? Math.max(1, Math.ceil(Math.max(1, imageEl.width - offsetX) / CHUNK_SIZE))
    : 0;
  const gridRows = imageEl
    ? Math.max(1, Math.ceil(Math.max(1, imageEl.height - offsetY) / CHUNK_SIZE))
    : 0;

  // Prune any out-of-range selected keys if offsets change
  const validSelectedKeys = useMemo(() => {
    if (!imageEl) return [] as string[];
    return sortKeysRowMajor(
      selectedKeys.filter((k) => {
        const [c, r] = parseKey(k);
        return c >= 0 && c < gridCols && r >= 0 && r < gridRows;
      })
    );
  }, [selectedKeys, imageEl, gridCols, gridRows]);

  // Standard Scale & Fit quantization
  useEffect(() => {
    if (!imageEl || !open) return;
    if (isTopDown16 && importMode === 'chunks') return;
    const pixels = quantizeImageToPixels(
      imageEl,
      profile.width,
      profile.height,
      palette,
      ditherMode,
      isSprite,
      ditherStrength / 100
    );
    setQuantized(pixels);
  }, [imageEl, profile.width, profile.height, palette, ditherMode, ditherStrength, isSprite, open, isTopDown16, importMode]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !quantized) return;
    canvas.width = profile.width;
    canvas.height = profile.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = renderIndexedToRgba(quantized, profile.width, profile.height, palette, isSprite);
    ctx.putImageData(data, 0, 0);
  }, [quantized, profile.width, profile.height, palette, isSprite]);

  // Draw crisp source image on the chunk picker canvas
  useEffect(() => {
    const canvas = sheetCanvasRef.current;
    if (!canvas || !imageEl || !isTopDown16 || importMode !== 'chunks') return;
    canvas.width = imageEl.width;
    canvas.height = imageEl.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, imageEl.width, imageEl.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(imageEl, 0, 0);
  }, [imageEl, isTopDown16, importMode]);

  // Live quantized preview for every selected 16x16 chunk (snapped or free-placed)
  const quantizedChunks = useMemo(() => {
    if (!imageEl || !open || !isTopDown16 || importMode !== 'chunks') return [];
    if (!snapToGrid) {
      return freeChunks.map((box) => {
        const pixels = quantizeImageRegionToPixels(
          imageEl,
          box.x,
          box.y,
          CHUNK_SIZE,
          CHUNK_SIZE,
          palette,
          ditherMode,
          true,
          ditherStrength / 100
        );
        return {
          key: box.id,
          label: `(${box.x},${box.y})`,
          name: `${imageName} ${box.x},${box.y}`,
          pixels,
        };
      });
    }
    return validSelectedKeys.map((key) => {
      const [c, r] = parseKey(key);
      const sx = offsetX + c * CHUNK_SIZE;
      const sy = offsetY + r * CHUNK_SIZE;
      const pixels = quantizeImageRegionToPixels(
        imageEl,
        sx,
        sy,
        CHUNK_SIZE,
        CHUNK_SIZE,
        palette,
        ditherMode,
        true,
        ditherStrength / 100
      );
      return {
        key,
        label: `${c},${r}`,
        name: `${imageName} ${c},${r}`,
        pixels,
      };
    });
  }, [
    imageEl,
    open,
    isTopDown16,
    importMode,
    snapToGrid,
    freeChunks,
    validSelectedKeys,
    offsetX,
    offsetY,
    palette,
    ditherMode,
    ditherStrength,
    imageName,
  ]);

  if (!open) return null;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith('.json')) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (parsed?.version === 1 && Array.isArray(parsed.layers) && parsed.profile) {
            onImportProject(parsed as SerializedProject);
            onClose();
          } else if (parsed?.width && parsed?.height && parsed?.constraintMode) {
            onImportCustomProfile(parsed as EditorProfile);
            onClose();
          } else {
            setError('Unrecognized JSON format. Select a RasterLab project or profile JSON.');
          }
        } catch {
          setError('Could not parse JSON file.');
        }
      };
      reader.readAsText(file);
      return;
    }

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image (PNG/JPG/GIF) or a RasterLab .json file.');
      return;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 18).trim() || 'Sprite';
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImageEl(img);
      setImageName(baseName);
      setOffsetX(0);
      setOffsetY(0);
      if (isTopDown16) {
        const autoZoom = img.width <= 96 ? 4 : img.width <= 192 ? 3 : img.width <= 320 ? 2 : 1;
        setSheetZoom(autoZoom);
        setImportMode('chunks');
        const detected = detectNonEmptyChunks(img, CHUNK_SIZE, CHUNK_SIZE, 0, 0);
        // Preselect the first non-empty chunk (or 0,0) so the user immediately sees a live preview
        const firstKey = detected.length > 0 ? detected[0] : '0,0';
        setSelectedKeys([firstKey]);
        const [fc, fr] = parseKey(firstKey);
        const firstFreeId = nextFreeId();
        setFreeChunks([{ id: firstFreeId, x: fc * CHUNK_SIZE, y: fr * CHUNK_SIZE }]);
        setActiveFreeId(firstFreeId);
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      setError('Failed to decode the selected image.');
      URL.revokeObjectURL(url);
    };
    img.src = url;
    // Allow re-selecting the same file later
    e.target.value = '';
  };

  const toggleChunkWithDragStart = (key: string) => {
    const exists = selectedKeys.includes(key);
    dragModeRef.current = exists ? 'remove' : 'add';
    setSelectedKeys((prev) => (exists ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const applyDragToChunk = (key: string) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    setSelectedKeys((prev) => {
      const exists = prev.includes(key);
      if (mode === 'add' && !exists) return [...prev, key];
      if (mode === 'remove' && exists) return prev.filter((k) => k !== key);
      return prev;
    });
  };

  const selectAllChunks = () => {
    const all: string[] = [];
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        all.push(`${c},${r}`);
      }
    }
    setSelectedKeys(all);
  };

  const selectNonEmptyChunks = () => {
    if (!imageEl) return;
    setSelectedKeys(detectNonEmptyChunks(imageEl, CHUNK_SIZE, CHUNK_SIZE, offsetX, offsetY));
  };

  const handleToggleSnapToGrid = (checked: boolean) => {
    freeDragRef.current = null;
    dragModeRef.current = null;
    if (!checked) {
      const converted =
        validSelectedKeys.length > 0
          ? validSelectedKeys.map((key) => {
              const [c, r] = parseKey(key);
              return {
                id: nextFreeId(),
                x: offsetX + c * CHUNK_SIZE,
                y: offsetY + r * CHUNK_SIZE,
              };
            })
          : [{ id: nextFreeId(), x: offsetX, y: offsetY }];
      setFreeChunks(converted);
      setActiveFreeId(converted[0]?.id ?? null);
    }
    setSnapToGrid(checked);
  };

  const addFreeBox = (rawX?: number, rawY?: number) => {
    if (!imageEl) return;
    const minX = -(CHUNK_SIZE - 1);
    const minY = -(CHUNK_SIZE - 1);
    const maxX = Math.max(0, imageEl.width - 1);
    const maxY = Math.max(0, imageEl.height - 1);
    const activeBox = freeChunks.find((b) => b.id === activeFreeId);
    const baseX = rawX !== undefined ? rawX : activeBox ? activeBox.x + 8 : 0;
    const baseY = rawY !== undefined ? rawY : activeBox ? activeBox.y + 8 : 0;
    const id = nextFreeId();
    const box = {
      id,
      x: Math.max(minX, Math.min(maxX, baseX)),
      y: Math.max(minY, Math.min(maxY, baseY)),
    };
    setFreeChunks((prev) => [...prev, box]);
    setActiveFreeId(id);
    return box;
  };

  const removeFreeBox = (id: string) => {
    setFreeChunks((prev) => {
      const next = prev.filter((b) => b.id !== id);
      if (activeFreeId === id) {
        setActiveFreeId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
  };

  const resetAndClose = () => {
    setImageEl(null);
    setQuantized(null);
    setSelectedKeys([]);
    setFreeChunks([]);
    setActiveFreeId(null);
    freeDragRef.current = null;
    dragModeRef.current = null;
    onClose();
  };

  const showChunkUI = isTopDown16 && importMode === 'chunks';
  const activeFreeBox = !snapToGrid
    ? freeChunks.find((b) => b.id === activeFreeId) ?? null
    : null;
  const freeMinX = -(CHUNK_SIZE - 1);
  const freeMinY = -(CHUNK_SIZE - 1);
  const freeMaxX = imageEl ? Math.max(0, imageEl.width - 1) : 0;
  const freeMaxY = imageEl ? Math.max(0, imageEl.height - 1) : 0;

  const sheetPadLeft = imageEl
    ? snapToGrid
      ? offsetX < 0
        ? Math.max(12, -offsetX * sheetZoom + 12)
        : 12
      : Math.max(12, -Math.min(0, ...freeChunks.map((b) => b.x)) * sheetZoom + 12)
    : 12;
  const sheetPadTop = imageEl
    ? snapToGrid
      ? offsetY < 0
        ? Math.max(12, -offsetY * sheetZoom + 12)
        : 12
      : Math.max(12, -Math.min(0, ...freeChunks.map((b) => b.y)) * sheetZoom + 12)
    : 12;
  const sheetPadRight = imageEl
    ? snapToGrid
      ? Math.max(12, offsetX > 0 ? offsetX * sheetZoom + 12 : 12)
      : Math.max(
          12,
          Math.max(0, ...freeChunks.map((b) => b.x + CHUNK_SIZE - imageEl.width)) * sheetZoom + 12
        )
    : 12;
  const sheetPadBottom = imageEl
    ? snapToGrid
      ? Math.max(12, offsetY > 0 ? offsetY * sheetZoom + 12 : 12)
      : Math.max(
          12,
          Math.max(0, ...freeChunks.map((b) => b.y + CHUNK_SIZE - imageEl.height)) * sheetZoom + 12
        )
    : 12;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import image or project"
      onClick={onClose}
    >
      <div
        className={`w-full ${
          showChunkUI && imageEl ? 'max-w-3xl' : 'max-w-xl'
        } max-h-[90vh] bg-[#181B20] border border-[#2A2F38] rounded-lg shadow-2xl flex flex-col overflow-hidden transition-all`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2A2F38] shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EAF0]">Import Image or Project</h2>
            <p className="text-[11px] text-[#8B95A5]">
              {isTopDown16
                ? 'Select 16×16 chunks from a sprite sheet or quantize a full image into Freeform sprites'
                : `Quantize PNG/JPG/GIF into ${profile.name} (${profile.maxColors} colors) or load JSON`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="w-7 h-7 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto studio-scroll flex-1 min-h-0">
          <label
            className={`flex flex-col items-center justify-center gap-1.5 ${
              imageEl ? 'py-3 px-4' : 'py-6 px-4'
            } rounded-md border border-dashed border-[#3D4655] bg-[#14171C] hover:border-[#D99B26]/70 cursor-pointer transition-colors text-center shrink-0`}
          >
            <div className="flex items-center gap-2 text-xs font-medium text-[#E6EAF0]">
              <Upload className="w-4 h-4 text-[#9AA4B2]" />
              <span>
                {imageEl ? `Loaded: ${imageName} (${imageEl.width}×${imageEl.height}) — Click to replace` : 'Choose PNG, JPG, GIF, or RasterLab .json'}
              </span>
            </div>
            {!imageEl && (
              <span className="text-[11px] text-[#6F7A8A]">
                {isTopDown16
                  ? 'Sprite sheets can be sliced into selectable 16×16 pixel blocks'
                  : 'Images are scaled and mapped to the active palette client-side'}
              </span>
            )}
            <input
              type="file"
              accept="image/*,.json"
              onChange={handleFile}
              className="hidden"
            />
          </label>

          {error && (
            <div className="px-3 py-2 rounded bg-[#EF4444]/10 border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          {/* Mode switcher for Top-Down 16x16 profile */}
          {imageEl && isTopDown16 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded bg-[#111317] border border-[#2A2F38]">
                <button
                  type="button"
                  onClick={() => setImportMode('chunks')}
                  className={`px-3 py-1 rounded text-[11px] font-medium transition-colors ${
                    importMode === 'chunks'
                      ? 'bg-[#232830] text-[#D99B26]'
                      : 'text-[#8B95A5] hover:text-[#E6EAF0]'
                  }`}
                >
                  16×16 Chunks
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('fit')}
                  className={`px-3 py-1 rounded text-[11px] font-medium transition-colors ${
                    importMode === 'fit'
                      ? 'bg-[#232830] text-[#D99B26]'
                      : 'text-[#8B95A5] hover:text-[#E6EAF0]'
                  }`}
                >
                  Scale &amp; Fit
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#C6CDD8]">
                <label className="flex items-center gap-1.5">
                  <span className="text-[#9AA4B2]">Dither</span>
                  <select
                    aria-label="Dithering algorithm"
                    value={ditherMode}
                    onChange={(e) => setDitherMode(e.target.value as DitherMode)}
                    className="h-7 px-2 rounded bg-[#111317] border border-[#2A2F38] text-[11px] text-[#E6EAF0] outline-none focus:border-[#D99B26]/70"
                  >
                    {DITHER_MODE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-[#181B20]">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label
                  className={`flex items-center gap-1.5 ${
                    ditherMode === 'none' ? 'opacity-45' : ''
                  }`}
                >
                  <span className="text-[#9AA4B2]">Strength</span>
                  <input
                    type="range"
                    aria-label="Dithering strength"
                    min={0}
                    max={200}
                    step={5}
                    disabled={ditherMode === 'none'}
                    value={ditherStrength}
                    onChange={(e) => setDitherStrength(Number(e.target.value))}
                    className="w-20 accent-[#D99B26]"
                  />
                  <span className="w-8 font-mono tabular-nums text-[10px] text-[#E6EAF0] text-right">
                    {ditherStrength}%
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* 16x16 Sprite Sheet Chunk Selector */}
          {imageEl && showChunkUI && (
            <div className="flex flex-col gap-3 min-h-0">
              {/* Grid / Free placement controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#14171C] border border-[#2A2F38] rounded px-3 py-2">
                <div className="flex flex-wrap items-center gap-3 text-[#9AA4B2]">
                  <label className="flex items-center gap-1.5 text-[#E6EAF0] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={snapToGrid}
                      onChange={(e) => handleToggleSnapToGrid(e.target.checked)}
                      className="accent-[#D99B26]"
                    />
                    <span>Snap to grid</span>
                  </label>

                  {snapToGrid ? (
                    <>
                      <span className="font-mono tabular-nums text-[#C6CDD8]">
                        {gridCols}×{gridRows} blocks
                      </span>
                      <label className="flex items-center gap-1">
                        <span>Offset X</span>
                        <input
                          type="number"
                          min={-15}
                          max={15}
                          value={offsetX}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '' || raw === '-') {
                              setOffsetX(0);
                              return;
                            }
                            const parsed = parseInt(raw, 10);
                            if (!Number.isNaN(parsed)) {
                              setOffsetX(Math.max(-15, Math.min(15, parsed)));
                            }
                          }}
                          className="w-14 h-6 px-1.5 rounded bg-[#111317] border border-[#2A2F38] font-mono text-[#E6EAF0] tabular-nums"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span>Y</span>
                        <input
                          type="number"
                          min={-15}
                          max={15}
                          value={offsetY}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '' || raw === '-') {
                              setOffsetY(0);
                              return;
                            }
                            const parsed = parseInt(raw, 10);
                            if (!Number.isNaN(parsed)) {
                              setOffsetY(Math.max(-15, Math.min(15, parsed)));
                            }
                          }}
                          className="w-14 h-6 px-1.5 rounded bg-[#111317] border border-[#2A2F38] font-mono text-[#E6EAF0] tabular-nums"
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      <span className="font-mono tabular-nums text-[#C6CDD8]">
                        {freeChunks.length} box{freeChunks.length === 1 ? '' : 'es'}
                      </span>
                      <label className="flex items-center gap-1">
                        <span>X</span>
                        <input
                          type="number"
                          min={freeMinX}
                          max={freeMaxX}
                          disabled={!activeFreeBox}
                          value={activeFreeBox ? activeFreeBox.x : 0}
                          onChange={(e) => {
                            if (!activeFreeBox) return;
                            const raw = e.target.value;
                            if (raw === '' || raw === '-') {
                              setFreeChunks((prev) =>
                                prev.map((b) => (b.id === activeFreeBox.id ? { ...b, x: 0 } : b))
                              );
                              return;
                            }
                            const parsed = parseInt(raw, 10);
                            if (!Number.isNaN(parsed)) {
                              const nx = Math.max(freeMinX, Math.min(freeMaxX, parsed));
                              setFreeChunks((prev) =>
                                prev.map((b) => (b.id === activeFreeBox.id ? { ...b, x: nx } : b))
                              );
                            }
                          }}
                          className="w-14 h-6 px-1.5 rounded bg-[#111317] border border-[#2A2F38] font-mono text-[#E6EAF0] tabular-nums disabled:opacity-40"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span>Y</span>
                        <input
                          type="number"
                          min={freeMinY}
                          max={freeMaxY}
                          disabled={!activeFreeBox}
                          value={activeFreeBox ? activeFreeBox.y : 0}
                          onChange={(e) => {
                            if (!activeFreeBox) return;
                            const raw = e.target.value;
                            if (raw === '' || raw === '-') {
                              setFreeChunks((prev) =>
                                prev.map((b) => (b.id === activeFreeBox.id ? { ...b, y: 0 } : b))
                              );
                              return;
                            }
                            const parsed = parseInt(raw, 10);
                            if (!Number.isNaN(parsed)) {
                              const ny = Math.max(freeMinY, Math.min(freeMaxY, parsed));
                              setFreeChunks((prev) =>
                                prev.map((b) => (b.id === activeFreeBox.id ? { ...b, y: ny } : b))
                              );
                            }
                          }}
                          className="w-14 h-6 px-1.5 rounded bg-[#111317] border border-[#2A2F38] font-mono text-[#E6EAF0] tabular-nums disabled:opacity-40"
                        />
                      </label>
                    </>
                  )}

                  <div className="flex items-center gap-0.5 bg-[#111317] border border-[#2A2F38] rounded p-0.5">
                    {[1, 2, 3, 4].map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setSheetZoom(z)}
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          sheetZoom === z
                            ? 'bg-[#D99B26] text-[#111317] font-semibold'
                            : 'text-[#8B95A5] hover:text-[#E6EAF0]'
                        }`}
                      >
                        {z}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {snapToGrid ? (
                    <>
                      <button
                        type="button"
                        onClick={selectNonEmptyChunks}
                        className="px-2 py-1 rounded bg-[#20242B] border border-[#2A2F38] hover:border-[#D99B26]/60 text-[#E6EAF0]"
                      >
                        Non-empty
                      </button>
                      <button
                        type="button"
                        onClick={selectAllChunks}
                        className="px-2 py-1 rounded bg-[#20242B] border border-[#2A2F38] hover:border-[#D99B26]/60 text-[#E6EAF0]"
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedKeys([])}
                        className="px-2 py-1 rounded bg-[#20242B] border border-[#2A2F38] hover:text-[#E6EAF0] text-[#9AA4B2]"
                      >
                        Clear
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => addFreeBox()}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#20242B] border border-[#2A2F38] hover:border-[#D99B26]/60 text-[#E6EAF0]"
                      >
                        <Plus className="w-3 h-3" />
                        Box
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFreeChunks([]);
                          setActiveFreeId(null);
                        }}
                        className="px-2 py-1 rounded bg-[#20242B] border border-[#2A2F38] hover:text-[#E6EAF0] text-[#9AA4B2]"
                      >
                        Clear
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Scrollable sprite sheet with interactive 16x16 grid or free boxes */}
              <div
                className="overflow-auto studio-scroll max-h-[290px] rounded border border-[#2A2F38] bg-[#0E1014] flex"
                style={{
                  paddingLeft: sheetPadLeft,
                  paddingTop: sheetPadTop,
                  paddingRight: sheetPadRight,
                  paddingBottom: sheetPadBottom,
                }}
              >
                <div
                  className="relative m-auto shrink-0 select-none"
                  style={{
                    width: imageEl.width * sheetZoom,
                    height: imageEl.height * sheetZoom,
                    backgroundImage:
                      'linear-gradient(45deg, #171A21 25%, transparent 25%), linear-gradient(-45deg, #171A21 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #171A21 75%), linear-gradient(-45deg, transparent 75%, #171A21 75%)',
                    backgroundSize: '12px 12px',
                    backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
                  }}
                >
                  <canvas
                    ref={sheetCanvasRef}
                    className="pixel-canvas block w-full h-full pointer-events-none"
                  />

                  {snapToGrid ? (
                    /* Click / drag selectable 16x16 grid cells */
                    <div className="absolute inset-0 overflow-visible">
                      {Array.from({ length: gridRows }, (_, r) =>
                        Array.from({ length: gridCols }, (_, c) => {
                          const key = `${c},${r}`;
                          const selIdx = validSelectedKeys.indexOf(key);
                          const isSelected = selIdx >= 0;
                          const cellLeft = (offsetX + c * CHUNK_SIZE) * sheetZoom;
                          const cellTop = (offsetY + r * CHUNK_SIZE) * sheetZoom;
                          const cellSize = CHUNK_SIZE * sheetZoom;
                          return (
                            <div
                              key={key}
                              onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.preventDefault();
                                toggleChunkWithDragStart(key);
                              }}
                              onPointerEnter={() => applyDragToChunk(key)}
                              style={{
                                left: cellLeft,
                                top: cellTop,
                                width: cellSize,
                                height: cellSize,
                              }}
                              title={`Block (${c}, ${r}) · px (${offsetX + c * CHUNK_SIZE}, ${offsetY + r * CHUNK_SIZE})`}
                              className={`absolute box-border cursor-pointer transition-colors ${
                                isSelected
                                  ? 'border-2 border-[#D99B26] bg-[#D99B26]/20 z-10'
                                  : 'border border-white/15 hover:border-[#60A5FA]/80 hover:bg-[#60A5FA]/10'
                              }`}
                            >
                              {isSelected && cellSize >= 24 && (
                                <span className="absolute top-0.5 left-0.5 px-1 rounded-[2px] bg-[#D99B26] text-[#111317] text-[9px] font-mono font-bold leading-tight tabular-nums pointer-events-none">
                                  {selIdx + 1}
                                </span>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    /* Free-positioned 16x16 boxes (1px drag accuracy, click empty spot to add) */
                    <div
                      className="absolute inset-0 overflow-visible cursor-crosshair"
                      onPointerDown={(e) => {
                        if (e.button !== 0 || e.target !== e.currentTarget) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const px = Math.floor((e.clientX - rect.left) / sheetZoom) - CHUNK_SIZE / 2;
                        const py = Math.floor((e.clientY - rect.top) / sheetZoom) - CHUNK_SIZE / 2;
                        const created = addFreeBox(px, py);
                        if (created) {
                          freeDragRef.current = {
                            id: created.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            startX: created.x,
                            startY: created.y,
                            zoom: sheetZoom,
                            minX: freeMinX,
                            maxX: freeMaxX,
                            minY: freeMinY,
                            maxY: freeMaxY,
                          };
                        }
                      }}
                    >
                      {freeChunks.map((box, idx) => {
                        const isActive = box.id === activeFreeId;
                        const boxSize = CHUNK_SIZE * sheetZoom;
                        return (
                          <div
                            key={box.id}
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              e.preventDefault();
                              setActiveFreeId(box.id);
                              freeDragRef.current = {
                                id: box.id,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                startX: box.x,
                                startY: box.y,
                                zoom: sheetZoom,
                                minX: freeMinX,
                                maxX: freeMaxX,
                                minY: freeMinY,
                                maxY: freeMaxY,
                              };
                            }}
                            style={{
                              left: box.x * sheetZoom,
                              top: box.y * sheetZoom,
                              width: boxSize,
                              height: boxSize,
                            }}
                            title={`Box ${idx + 1} · px (${box.x}, ${box.y})`}
                            className={`absolute box-border cursor-move ${
                              isActive
                                ? 'border-2 border-[#D99B26] bg-[#D99B26]/20 z-20'
                                : 'border-2 border-[#60A5FA]/80 bg-[#60A5FA]/15 hover:border-[#93C5FD] z-10'
                            }`}
                          >
                            {boxSize >= 24 && (
                              <span
                                className={`absolute top-0.5 left-0.5 px-1 rounded-[2px] text-[9px] font-mono font-bold leading-tight tabular-nums pointer-events-none ${
                                  isActive
                                    ? 'bg-[#D99B26] text-[#111317]'
                                    : 'bg-[#60A5FA] text-[#111317]'
                                }`}
                              >
                                {idx + 1}
                              </span>
                            )}
                            {isActive && (
                              <button
                                type="button"
                                aria-label={`Remove box ${idx + 1}`}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  removeFreeBox(box.id);
                                }}
                                className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-[#181B20] border border-[#D99B26] text-[#E6EAF0] hover:bg-[#EF4444] hover:border-[#EF4444] flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Selected chunks quantized preview strip */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#9AA4B2]">
                  <span>
                    Selected preview ({quantizedChunks.length} × 16×16)
                  </span>
                  <span className="text-[#6F7A8A]">
                    {snapToGrid
                      ? 'Click or drag blocks above to select'
                      : 'Drag boxes freely · Click image to add · Arrows nudge (Shift 4px)'}
                  </span>
                </div>
                {quantizedChunks.length > 0 ? (
                  <div className="flex items-center gap-2 overflow-x-auto studio-scroll p-2 rounded bg-[#111317] border border-[#2A2F38]">
                    {quantizedChunks.map((ch, idx) => {
                      const isActive = !snapToGrid && ch.key === activeFreeId;
                      return (
                        <div
                          key={ch.key}
                          onClick={() => {
                            if (!snapToGrid) setActiveFreeId(ch.key);
                          }}
                          className={`shrink-0 flex flex-col items-center gap-1 p-1.5 rounded bg-[#181B20] border ${
                            !snapToGrid ? 'cursor-pointer' : ''
                          } ${
                            isActive
                              ? 'border-[#D99B26]'
                              : 'border-[#2A2F38] hover:border-[#3D4655]'
                          }`}
                        >
                          <ChunkPreviewCanvas pixels={ch.pixels} palette={palette} />
                          <span className="text-[9px] font-mono tabular-nums text-[#9AA4B2]">
                            {idx + 1}. {ch.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-3 rounded bg-[#111317] border border-[#2A2F38] text-[11px] text-[#6F7A8A] text-center">
                    {snapToGrid
                      ? 'No 16×16 blocks selected yet.'
                      : 'Click the image or + Box to place a 16×16 capture box.'}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Standard Scale & Fit preview */}
          {imageEl && !showChunkUI && quantized && (
            <div className="flex flex-col gap-3">
              {!isTopDown16 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#9AA4B2]">
                    Preview ({profile.width}×{profile.height})
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-[#C6CDD8]">
                    <label className="flex items-center gap-1.5">
                      <span className="text-[#9AA4B2]">Dither</span>
                      <select
                        aria-label="Dithering algorithm"
                        value={ditherMode}
                        onChange={(e) => setDitherMode(e.target.value as DitherMode)}
                        className="h-7 px-2 rounded bg-[#111317] border border-[#2A2F38] text-[11px] text-[#E6EAF0] outline-none focus:border-[#D99B26]/70"
                      >
                        {DITHER_MODE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className="bg-[#181B20]">
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label
                      className={`flex items-center gap-1.5 ${
                        ditherMode === 'none' ? 'opacity-45' : ''
                      }`}
                    >
                      <span className="text-[#9AA4B2]">Strength</span>
                      <input
                        type="range"
                        aria-label="Dithering strength"
                        min={0}
                        max={200}
                        step={5}
                        disabled={ditherMode === 'none'}
                        value={ditherStrength}
                        onChange={(e) => setDitherStrength(Number(e.target.value))}
                        className="w-20 accent-[#D99B26]"
                      />
                      <span className="w-8 font-mono tabular-nums text-[10px] text-[#E6EAF0] text-right">
                        {ditherStrength}%
                      </span>
                    </label>
                  </div>
                </div>
              )}
              <div className="p-3 rounded bg-[#111317] border border-[#2A2F38] flex items-center justify-center">
                <canvas
                  ref={previewRef}
                  className="pixel-canvas max-h-60 w-auto border border-[#2A2F38]"
                  style={{
                    minWidth: profile.width <= 16 ? 128 : 256,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#2A2F38] bg-[#14171C] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-[#8B95A5] font-mono tabular-nums">
            {imageEl && showChunkUI
              ? `${quantizedChunks.length} chunk${quantizedChunks.length === 1 ? '' : 's'} ready`
              : ''}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded text-xs text-[#C6CDD8] hover:text-[#E6EAF0] hover:bg-[#232830]"
            >
              Cancel
            </button>

            {showChunkUI ? (
              <>
                <button
                  type="button"
                  disabled={quantizedChunks.length === 0}
                  onClick={() => {
                    if (quantizedChunks.length === 0) return;
                    onApplyQuantizedPixels(quantizedChunks[0].pixels);
                    resetAndClose();
                  }}
                  className="px-3.5 py-2 rounded text-xs font-medium bg-[#232830] border border-[#323945] text-[#E6EAF0] hover:border-[#D99B26]/60 disabled:opacity-40 disabled:pointer-events-none"
                >
                  {quantizedChunks.length > 1 ? 'Apply First to Active' : 'Apply to Active'}
                </button>
                <button
                  type="button"
                  disabled={quantizedChunks.length === 0 || !onImportTopDownChunks}
                  onClick={() => {
                    if (quantizedChunks.length === 0 || !onImportTopDownChunks) return;
                    onImportTopDownChunks(
                      quantizedChunks.map((ch) => ({ name: ch.name, pixels: ch.pixels })),
                      false
                    );
                    resetAndClose();
                  }}
                  className="px-4 py-2 rounded bg-[#D99B26] text-[#111317] text-xs font-semibold hover:bg-[#E8AE3B] disabled:opacity-40 disabled:pointer-events-none"
                >
                  Import {quantizedChunks.length || ''} to Pool
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!quantized}
                onClick={() => {
                  if (!quantized) return;
                  onApplyQuantizedPixels(quantized);
                  resetAndClose();
                }}
                className="px-4 py-2 rounded bg-[#D99B26] text-[#111317] text-xs font-semibold hover:bg-[#E8AE3B] disabled:opacity-40 disabled:pointer-events-none"
              >
                Apply to Active Layer
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const ChunkPreviewCanvas: React.FC<{ pixels: Uint8Array; palette: string[] }> = ({
  pixels,
  palette,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = CHUNK_SIZE;
    c.height = CHUNK_SIZE;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const img = renderIndexedToRgba(pixels, CHUNK_SIZE, CHUNK_SIZE, palette, true);
    ctx.putImageData(img, 0, 0);
  }, [pixels, palette]);

  return (
    <canvas
      ref={ref}
      className="pixel-canvas w-10 h-10 bg-[#111317] rounded-[2px] border border-[#2A2F38]"
    />
  );
};
