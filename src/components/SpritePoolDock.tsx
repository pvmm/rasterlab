import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Pause,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import {
  MSX2_SPRITE_MAX_PLANES,
  MSX2_SPRITE_PATTERN_LIMIT,
  type EditorLayer,
  type EditorProfile,
  type SpriteFrame,
  type SpritePattern,
} from '../types/editor';
import { compositeLayers, renderIndexedToRgba } from '../utils/pixelEngine';

interface SpritePoolDockProps {
  profile: EditorProfile;
  palette: string[];
  patterns: SpritePattern[];
  frames: SpriteFrame[];
  activeFrameId: string;
  activeLayerId: string;
  isPlaying: boolean;
  cycleLoop: boolean;
  fps: number;
  onTogglePlay: () => void;
  onToggleCycle: () => void;
  onChangeFps: (fps: number) => void;
  onSelectFrame: (frameId: string) => void;
  onAddFrame: () => void;
  onDuplicateFrame: (frameId: string) => void;
  onDeleteFrame: (frameId: string) => void;
  onReorderPattern: (fromIdx: number, toIdx: number) => void;
  onAssignPatternToActiveLayer: (patternId: string) => void;
  onAddPattern: (count?: number) => void;
  onDuplicatePattern: (patternId: string) => void;
  onDeletePattern: (patternId: string) => void;
  onDragPatternStart?: (patternId: string) => void;
  onDragPatternEnd?: () => void;
  onChangePatternMaxLayers?: (patternId: string, maxLayers: number) => void;
  getPatternPalette?: (pattern: SpritePattern) => { id: string; number: number; name: string; colors: string[] };
}

export const SpritePoolDock: React.FC<SpritePoolDockProps> = ({
  profile,
  palette,
  patterns,
  frames,
  activeFrameId,
  activeLayerId,
  isPlaying,
  cycleLoop,
  fps,
  onTogglePlay,
  onToggleCycle,
  onChangeFps,
  onSelectFrame,
  onAddFrame,
  onDuplicateFrame,
  onDeleteFrame,
  onReorderPattern,
  onAssignPatternToActiveLayer,
  onAddPattern,
  onDuplicatePattern,
  onDeletePattern,
  onDragPatternStart,
  onDragPatternEnd,
  onChangePatternMaxLayers,
  getPatternPalette,
}) => {
  const [tab, setTab] = useState<'pool' | 'animation'>('pool');
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const isTopDownSprite = profile.constraintMode === 'sprite_topdown';
  const activeFrame = frames.find((f) => f.id === activeFrameId) || frames[0];
  const activeLayer = activeFrame?.layers.find((l) => l.id === activeLayerId);
  const overLimit = !isTopDownSprite && patterns.length > MSX2_SPRITE_PATTERN_LIMIT;

  // Map each patternId -> layers in the active frame that allocate it
  const activeAllocations = new Map<string, number[]>();
  activeFrame?.layers.forEach((layer, idx) => {
    if (!layer.patternId) return;
    const list = activeAllocations.get(layer.patternId) || [];
    list.push(idx);
    activeAllocations.set(layer.patternId, list);
  });

  // Map each patternId -> total frame references
  const allUsageCount = new Map<string, number>();
  frames.forEach((f) => {
    f.layers.forEach((l) => {
      if (!l.patternId) return;
      allUsageCount.set(l.patternId, (allUsageCount.get(l.patternId) || 0) + 1);
    });
  });

  const patternIndexMap = new Map<string, number>();
  patterns.forEach((p, i) => patternIndexMap.set(p.id, i));

  return (
    <section
      aria-label="Sprite pattern pool and animation timeline"
      className="h-[178px] shrink-0 bg-[#15181D] border-t border-[#2A2F38] flex flex-col overflow-hidden select-none"
    >
      {/* Dock header bar */}
      <div className="h-9 shrink-0 px-3.5 border-b border-[#2A2F38] flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#111317] border border-[#2A2F38]">
            <button
              type="button"
              onClick={() => setTab('pool')}
              className={`px-2.5 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                tab === 'pool' ? 'bg-[#232830] text-[#E6EAF0]' : 'text-[#8B95A5] hover:text-[#E6EAF0]'
              }`}
            >
              {isTopDownSprite
                ? `Sprite Pool (${patterns.length})`
                : `Pattern Pool (${patterns.length}/${MSX2_SPRITE_PATTERN_LIMIT})`}
            </button>
            <button
              type="button"
              onClick={() => setTab('animation')}
              className={`px-2.5 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                tab === 'animation' ? 'bg-[#232830] text-[#E6EAF0]' : 'text-[#8B95A5] hover:text-[#E6EAF0]'
              }`}
            >
              Animation ({frames.length})
            </button>
          </div>

          {overLimit && (
            <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-[#F87171] font-mono tabular-nums whitespace-nowrap">
              <AlertTriangle className="w-3.5 h-3.5" />
              Exceeds MSX2 limit by {patterns.length - MSX2_SPRITE_PATTERN_LIMIT}
            </span>
          )}
        </div>

        {/* Always-accessible animation controls + pool actions */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-[#111317] border border-[#2A2F38] rounded p-0.5">
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={frames.length < 2}
              title={isPlaying ? 'Pause animation' : 'Play animation'}
              className={`w-6 h-6 rounded flex items-center justify-center transition-colors disabled:opacity-35 ${
                isPlaying
                  ? 'bg-[#D99B26] text-[#111317]'
                  : 'text-[#C6CDD8] hover:text-[#E6EAF0] hover:bg-[#232830]'
              }`}
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={onToggleCycle}
              title={cycleLoop ? 'Cycle loop enabled' : 'Play once (stop at last frame)'}
              aria-pressed={cycleLoop}
              className={`px-1.5 h-6 rounded flex items-center gap-1 text-[10px] font-medium transition-colors ${
                cycleLoop
                  ? 'bg-[#232830] text-[#D99B26]'
                  : 'text-[#6F7A8A] hover:text-[#E6EAF0]'
              }`}
            >
              <Repeat className="w-3 h-3" />
              Cycle
            </button>
            <select
              aria-label="Animation FPS"
              value={fps}
              onChange={(e) => onChangeFps(Number(e.target.value))}
              className="h-6 bg-transparent text-[10px] font-mono text-[#C6CDD8] px-1 outline-none"
            >
              {[2, 4, 6, 8, 12, 16].map((v) => (
                <option key={v} value={v} className="bg-[#181B20]">
                  {v} fps
                </option>
              ))}
            </select>
          </div>

          {tab === 'pool' ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onAddPattern(1)}
                title={isTopDownSprite ? 'Add blank sprite to pool' : 'Add blank sprite pattern to pool'}
                className="h-6 px-2 rounded bg-[#20242B] border border-[#2A2F38] hover:border-[#D99B26]/60 text-[11px] text-[#E6EAF0] flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                {isTopDownSprite ? 'Sprite' : 'Pattern'}
              </button>
              {!isTopDownSprite && (
                <button
                  type="button"
                  onClick={() => onAddPattern(8)}
                  title="Add 8 blank sprite patterns to pool"
                  className="h-6 px-1.5 rounded bg-[#20242B] border border-[#2A2F38] hover:border-[#D99B26]/60 text-[10px] font-mono text-[#9AA4B2] hover:text-[#E6EAF0] whitespace-nowrap"
                >
                  +8
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onAddFrame}
              title="Add animation frame"
              className="h-6 px-2 rounded bg-[#20242B] border border-[#2A2F38] hover:border-[#D99B26]/60 text-[11px] text-[#E6EAF0] flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              Frame
            </button>
          )}
        </div>
      </div>

      {/* Dock content */}
      <div className="flex-1 overflow-auto studio-scroll px-3.5 py-2.5">
        {tab === 'pool' ? (
          <div className="flex flex-wrap gap-1.5 items-start">
            {patterns.map((pat, idx) => {
              const allocatedPlanes = activeAllocations.get(pat.id) || [];
              const isSelectedByActiveLayer = activeLayer?.patternId === pat.id;
              const isOverflow = !isTopDownSprite && idx >= MSX2_SPRITE_PATTERN_LIMIT;
              const usageCount = allUsageCount.get(pat.id) || 0;
              const isDragging = dragFrom === idx;
              const isDropTarget = dragOver === idx && dragFrom !== null && dragFrom !== idx;

              const patPalInfo =
                isTopDownSprite && getPatternPalette
                  ? getPatternPalette(pat)
                  : null;
              const thumbPalette = patPalInfo ? patPalInfo.colors : palette;
              const patMaxLayers =
                typeof pat.maxLayers === 'number' && Number.isFinite(pat.maxLayers)
                  ? Math.max(1, Math.min(MSX2_SPRITE_MAX_PLANES, Math.floor(pat.maxLayers)))
                  : MSX2_SPRITE_MAX_PLANES;

              return (
                <div
                  key={pat.id}
                  draggable
                  onDragStart={(e) => {
                    setDragFrom(idx);
                    e.dataTransfer.effectAllowed = 'copyMove';
                    e.dataTransfer.setData('text/plain', String(idx));
                    e.dataTransfer.setData('application/x-rasterlab-pattern', pat.id);
                    onDragPatternStart?.(pat.id);
                  }}
                  onDragOver={(e) => {
                    if (dragFrom === null) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOver !== idx) setDragOver(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOver === idx) setDragOver(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromIdx = dragFrom !== null ? dragFrom : parseInt(e.dataTransfer.getData('text/plain'), 10);
                    setDragFrom(null);
                    setDragOver(null);
                    if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
                      onReorderPattern(fromIdx, idx);
                    }
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                    onDragPatternEnd?.();
                  }}
                  onClick={() => onAssignPatternToActiveLayer(pat.id)}
                  title={`#${idx} ${pat.name}${isTopDownSprite ? ` · Max layers: ${patMaxLayers}` : ''}${patPalInfo ? ` · Palette: ${patPalInfo.number} - ${patPalInfo.name}` : ''} · Used ${usageCount}× across frames · Click to edit · Drag to reorder slot`}
                  className={`group relative w-[52px] rounded border p-1 cursor-grab active:cursor-grabbing transition-all ${
                    isDragging ? 'opacity-40 scale-95' : ''
                  } ${
                    isDropTarget
                      ? 'border-[#4ADE80] ring-1 ring-[#4ADE80] bg-[#4ADE80]/10'
                      : isSelectedByActiveLayer
                      ? 'border-[#D99B26] bg-[#D99B26]/15'
                      : isOverflow
                      ? 'border-[#EF4444]/60 bg-[#EF4444]/10'
                      : allocatedPlanes.length > 0
                      ? 'border-[#60A5FA]/60 bg-[#1B212C]'
                      : 'border-[#2A2F38] bg-[#111317] hover:border-[#3E4654]'
                  }`}
                >
                  <PatternThumb
                    pattern={pat}
                    width={profile.width}
                    height={profile.height}
                    palette={thumbPalette}
                    isMode2={profile.constraintMode === 'sprite_mode2'}
                    isTopDown={profile.constraintMode === 'sprite_topdown'}
                    fallbackHex={
                      isSelectedByActiveLayer
                        ? '#D99B26'
                        : allocatedPlanes.length > 0
                        ? '#93C5FD'
                        : '#9AA4B2'
                    }
                  />
                  <div className="mt-1 flex items-center justify-between text-[9px] font-mono tabular-nums leading-none">
                    <span className={isOverflow ? 'text-[#F87171]' : 'text-[#9AA4B2]'}>
                      {idx.toString().padStart(2, '0')}
                    </span>
                    {isTopDownSprite && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!onChangePatternMaxLayers) return;
                          const next = patMaxLayers >= MSX2_SPRITE_MAX_PLANES ? 1 : patMaxLayers + 1;
                          onChangePatternMaxLayers(pat.id, next);
                        }}
                        title={`Max layers: ${patMaxLayers} (click to cycle 1–${MSX2_SPRITE_MAX_PLANES})`}
                        className="px-0.5 rounded text-[#60A5FA] hover:bg-[#60A5FA]/20 hover:text-[#93C5FD] font-semibold leading-none"
                      >
                        {patMaxLayers}
                      </button>
                    )}
                    {patPalInfo ? (
                      <span
                        className="text-[#D99B26] font-semibold"
                        title={`Palette: ${patPalInfo.number} - ${patPalInfo.name}`}
                      >
                        {patPalInfo.number}
                      </span>
                    ) : (
                      allocatedPlanes.length > 0 && (
                        <span className="text-[#D99B26] font-semibold">
                          P{allocatedPlanes[0]}
                        </span>
                      )
                    )}
                  </div>

                  {/* Quick hover duplicate/delete */}
                  <div className="absolute -top-1.5 -right-1.5 hidden group-hover:flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicatePattern(pat.id);
                      }}
                      title="Duplicate pattern"
                      className="w-4 h-4 rounded bg-[#232830] border border-[#3E4654] text-[#C6CDD8] hover:text-[#E6EAF0] flex items-center justify-center"
                    >
                      <Copy className="w-2.5 h-2.5" />
                    </button>
                    {patterns.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePattern(pat.id);
                        }}
                        title="Delete pattern"
                        className="w-4 h-4 rounded bg-[#232830] border border-[#3E4654] text-[#C6CDD8] hover:text-[#F87171] flex items-center justify-center"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex items-start gap-2 overflow-x-auto pb-1">
            {frames.map((frame, fIdx) => {
              const isActive = frame.id === activeFrameId;
              const usedSlots = frame.layers
                .map((l) => (l.patternId ? patternIndexMap.get(l.patternId) : undefined))
                .filter((v): v is number => v !== undefined);
              const hasOverflowSlot =
                !isTopDownSprite && usedSlots.some((s) => s >= MSX2_SPRITE_PATTERN_LIMIT);

              return (
                <div
                  key={frame.id}
                  onClick={() => onSelectFrame(frame.id)}
                  className={`group relative w-[86px] shrink-0 rounded-md border p-1.5 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[#232830] border-[#D99B26]'
                      : 'bg-[#111317] border-[#2A2F38] hover:border-[#3E4654]'
                  }`}
                >
                  <FrameThumb
                    frame={frame}
                    profile={profile}
                    palette={
                      profile.constraintMode === 'sprite_topdown' && getPatternPalette
                        ? (() => {
                            const patId = frame.layers[0]?.patternId;
                            const pat = patId ? patterns.find((p) => p.id === patId) : undefined;
                            return pat ? getPatternPalette(pat).colors : palette;
                          })()
                        : palette
                    }
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                    <span className="text-[#E6EAF0] font-medium truncate">
                      {fIdx + 1}. {frame.name}
                    </span>
                  </div>
                  <div
                    className={`text-[9px] font-mono tabular-nums truncate ${
                      hasOverflowSlot ? 'text-[#F87171]' : 'text-[#8B95A5]'
                    }`}
                  >
                    {usedSlots.length > 0 ? `Slots: ${usedSlots.map((s) => `#${s}`).join(',')}` : 'Empty'}
                  </div>

                  <div className="absolute top-1 right-1 hidden group-hover:flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicateFrame(frame.id);
                      }}
                      title="Duplicate frame"
                      className="w-4 h-4 rounded bg-[#181B20]/90 border border-[#3E4654] text-[#C6CDD8] hover:text-[#E6EAF0] flex items-center justify-center"
                    >
                      <Copy className="w-2.5 h-2.5" />
                    </button>
                    {frames.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFrame(frame.id);
                        }}
                        title="Delete frame"
                        className="w-4 h-4 rounded bg-[#181B20]/90 border border-[#3E4654] text-[#C6CDD8] hover:text-[#F87171] flex items-center justify-center"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

const PatternThumb: React.FC<{
  pattern: SpritePattern;
  width: number;
  height: number;
  palette: string[];
  isMode2: boolean;
  isTopDown: boolean;
  fallbackHex: string;
}> = ({ pattern, width, height, palette, isMode2, isTopDown, fallbackHex }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (isTopDown) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const val = pattern.pixels[y * width + x] & 0x0f;
          if (val !== 0) {
            ctx.fillStyle = palette[val] || fallbackHex;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
      return;
    }
    for (let y = 0; y < height; y++) {
      const colorIdx = isMode2
        ? (pattern.rowColors[y] ?? pattern.spriteColor) & 0x0f
        : pattern.spriteColor & 0x0f;
      ctx.fillStyle = colorIdx > 0 && palette[colorIdx] ? palette[colorIdx] : fallbackHex;
      for (let x = 0; x < width; x++) {
        if (pattern.pixels[y * width + x] !== 0) {
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }, [pattern, width, height, palette, isMode2, isTopDown, fallbackHex]);

  return (
    <div className="w-full aspect-square bg-[#181B20] rounded-[2px] flex items-center justify-center overflow-hidden">
      <canvas ref={ref} className="pixel-canvas w-full h-full" />
    </div>
  );
};

const FrameThumb: React.FC<{
  frame: SpriteFrame;
  profile: EditorProfile;
  palette: string[];
}> = ({ frame, profile, palette }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = profile.width;
    canvas.height = profile.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const composed = compositeLayers(
      frame.layers as EditorLayer[],
      profile.width,
      profile.height,
      profile.constraintMode
    );
    const img = renderIndexedToRgba(composed, profile.width, profile.height, palette, true);
    ctx.putImageData(img, 0, 0);
  }, [frame, profile, palette]);

  return (
    <div className="w-full aspect-square bg-[#181B20] rounded-[3px] border border-[#2A2F38] flex items-center justify-center overflow-hidden">
      <canvas ref={ref} className="pixel-canvas w-full h-full p-1" />
    </div>
  );
};
