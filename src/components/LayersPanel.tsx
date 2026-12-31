import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  MSX2_SPRITE_PATTERN_LIMIT,
  type EditorLayer,
  type EditorProfile,
  type SpritePattern,
} from '../types/editor';
import { encodeSpriteMode2ColorByte } from '../utils/pixelEngine';
import { formatBinaryByte, formatHexByte } from '../data/palettes';

interface LayersPanelProps {
  profile: EditorProfile;
  palette: string[];
  layers: EditorLayer[];
  activeLayerId: string;
  isolateLayerId: string | null;
  primaryColor: number;
  hoverRow: number | null;
  spritePatterns?: SpritePattern[];
  onSelectLayer: (id: string) => void;
  onToggleIsolate: (id: string) => void;
  onAddLayer: (enableCC?: boolean) => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onMoveLayer: (id: string, dir: -1 | 1) => void;
  onToggleVisible: (id: string) => void;
  onToggleLock: (id: string) => void;
  onRenameLayer: (id: string, name: string) => void;
  onSetLayerSpriteColor: (id: string, color: number) => void;
  onToggleLayerAllCC: (id: string, value: boolean) => void;
  onSetRowColor: (id: string, y: number, color: number) => void;
  onToggleRowCC: (id: string, y: number) => void;
  onToggleLayerEarlyClock: (id: string) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  profile,
  palette,
  layers,
  activeLayerId,
  isolateLayerId,
  primaryColor,
  hoverRow,
  spritePatterns,
  onSelectLayer,
  onToggleIsolate,
  onAddLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onMoveLayer,
  onToggleVisible,
  onToggleLock,
  onRenameLayer,
  onSetLayerSpriteColor,
  onToggleLayerAllCC,
  onSetRowColor,
  onToggleRowCC,
  onToggleLayerEarlyClock,
}) => {
  const isMode2 = profile.constraintMode === 'sprite_mode2';
  const isMode1 = profile.constraintMode === 'sprite_mode1';
  const isTopDown = profile.constraintMode === 'sprite_topdown';
  const activeLayer = layers.find((l) => l.id === activeLayerId) || layers[0];

  // Reverse list so highest-priority / top layer appears first visually
  const displayLayers = [...layers].reverse();

  // Compute live OR-color example for the active row in Mode 2
  const inspectedRow =
    isMode2 && activeLayer
      ? hoverRow !== null && hoverRow >= 0 && hoverRow < profile.height
        ? hoverRow
        : activeLayer.rowCC.findIndex(Boolean) >= 0
        ? activeLayer.rowCC.findIndex(Boolean)
        : 0
      : 0;

  const rowOrPreview = isMode2
    ? computeRowOrSummary(layers, inspectedRow)
    : [];

  return (
    <div className="flex flex-col gap-3 p-3.5">
      {/* Header actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#E6EAF0]">
          <Layers className="w-3.5 h-3.5 text-[#9AA4B2]" />
          <span>
            {isMode2
              ? 'Sprite Planes (OR Stack)'
              : isMode1
              ? 'Sprite Planes'
              : isTopDown
              ? 'Sprite Layers'
              : 'Layers'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {isMode2 && (
            <button
              type="button"
              onClick={() => onAddLayer(true)}
              title="Add new MSX2 sprite plane with CC OR-combine enabled"
              className="px-2 py-1 rounded text-[11px] font-medium bg-[#D99B26]/15 text-[#D99B26] hover:bg-[#D99B26]/25 transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              OR Plane
            </button>
          )}
          <button
            type="button"
            onClick={() => onAddLayer(false)}
            title="Add layer"
            aria-label="Add layer"
            className="w-7 h-7 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Layer stack list */}
      <div className="flex flex-col gap-1 max-h-48 overflow-y-auto studio-scroll pr-0.5">
        {displayLayers.map((layer, revIdx) => {
          const realIdx = layers.length - 1 - revIdx;
          const isActive = layer.id === activeLayerId;
          const isIsolated = isolateLayerId === layer.id;
          const ccActiveCount = layer.rowCC.filter(Boolean).length;
          const allCC = ccActiveCount === profile.height;

          return (
            <div
              key={layer.id}
              onClick={() => onSelectLayer(layer.id)}
              className={`rounded-md px-2 py-1.5 cursor-pointer transition-colors border ${
                isActive
                  ? 'bg-[#232830] border-[#D99B26]/70'
                  : 'bg-[#14171C] border-[#2A2F38] hover:border-[#3A4250]'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleVisible(layer.id);
                  }}
                  title={layer.visible ? 'Hide layer' : 'Show layer'}
                  className="text-[#9AA4B2] hover:text-[#E6EAF0] p-0.5"
                >
                  {layer.visible ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 text-[#5A6473]" />
                  )}
                </button>

                <input
                  type="text"
                  value={layer.name}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onRenameLayer(layer.id, e.target.value)}
                  className="flex-1 min-w-0 bg-transparent text-xs text-[#E6EAF0] focus:bg-[#111317] focus:px-1 rounded outline-none truncate"
                />

                {isMode2 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLayerAllCC(layer.id, !allCC);
                    }}
                    title="Toggle CC (Color Combine / OR bit 6) on all rows in this plane"
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums transition-colors ${
                      ccActiveCount > 0
                        ? 'bg-[#D99B26] text-[#111317] font-semibold'
                        : 'bg-[#1B1F26] text-[#6F7A8A] hover:text-[#E6EAF0]'
                    }`}
                  >
                    CC{ccActiveCount > 0 && !allCC ? `:${ccActiveCount}` : ''}
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLock(layer.id);
                  }}
                  title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                  className="text-[#6F7A8A] hover:text-[#E6EAF0] p-0.5"
                >
                  {layer.locked ? <Lock className="w-3 h-3 text-[#D99B26]" /> : <Unlock className="w-3 h-3" />}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-[#6F7A8A]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono tabular-nums">P{realIdx}</span>
                  {(isMode1 || isMode2 || isTopDown) && spritePatterns && layer.patternId && (() => {
                    const patIdx = spritePatterns.findIndex((p) => p.id === layer.patternId);
                    if (patIdx < 0) return null;
                    const over = patIdx >= MSX2_SPRITE_PATTERN_LIMIT;
                    return (
                      <span
                        title={`Allocated Sprite Pattern Table slot #${patIdx}${over ? ' (exceeds MSX2 64-pattern limit)' : ''}`}
                        className={`font-mono tabular-nums ${
                          over ? 'text-[#F87171]' : 'text-[#93C5FD]'
                        }`}
                      >
                        · Pat #{patIdx.toString().padStart(2, '0')}
                      </span>
                    );
                  })()}
                  {(isMode1 || isMode2) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSetLayerSpriteColor(layer.id, primaryColor & 0x0f);
                      }}
                      title="Set plane foreground color to active primary brush color"
                      className="inline-flex items-center gap-1 hover:text-[#E6EAF0]"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-[2px] border border-white/25"
                        style={{ backgroundColor: palette[layer.spriteColor & 0x0f] || '#000' }}
                      />
                      <span className="font-mono">
                        {isMode1 ? `Color ${layer.spriteColor}` : `Fill row #${primaryColor & 0x0f}`}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleIsolate(layer.id);
                    }}
                    title="Solo / isolate this layer"
                    className={`px-1 rounded text-[10px] font-mono ${
                      isIsolated ? 'bg-[#D99B26] text-[#111317]' : 'hover:text-[#E6EAF0]'
                    }`}
                  >
                    Solo
                  </button>
                  <button
                    type="button"
                    disabled={realIdx === layers.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(layer.id, 1);
                    }}
                    title="Move up (higher priority)"
                    className="p-0.5 hover:text-[#E6EAF0] disabled:opacity-25"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={realIdx === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(layer.id, -1);
                    }}
                    title="Move down (lower priority)"
                    className="p-0.5 hover:text-[#E6EAF0] disabled:opacity-25"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicateLayer(layer.id);
                    }}
                    title="Duplicate layer"
                    className="p-0.5 hover:text-[#E6EAF0]"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={layers.length <= 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteLayer(layer.id);
                    }}
                    title="Delete layer"
                    className="p-0.5 hover:text-[#F87171] disabled:opacity-25"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {isTopDown && (
        <div className="px-2.5 py-2 rounded bg-[#111317] border border-[#2A2F38] text-[10px] text-[#8B95A5] leading-relaxed">
          All 16 colors allowed anywhere while editing. MSX2 Mode 2 stacked-plane limits (default/max 4) are checked on export.
        </div>
      )}

      {/* MSX2 Sprite Mode 2 Row Color & CC (OR) Bit Table */}
      {isMode2 && activeLayer && (
        <div className="pt-2.5 border-t border-[#2A2F38] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-[#E6EAF0]">
                Color table · {activeLayer.name}
              </div>
              <div className="text-[10px] text-[#6F7A8A]">
                Click color chip to assign #{primaryColor & 0x0f} · CC sets bit 6 (OR)
              </div>
            </div>
            <label className="flex items-center gap-1 text-[10px] text-[#9AA4B2] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={activeLayer.earlyClock}
                onChange={() => onToggleLayerEarlyClock(activeLayer.id)}
                className="accent-[#D99B26]"
              />
              EC
            </label>
          </div>

          {/* Live Bitwise OR Math Summary for hovered/selected row */}
          {rowOrPreview.length >= 2 && (
            <div className="px-2.5 py-2 rounded bg-[#111317] border border-[#2A2F38] text-[10px] font-mono tabular-nums">
              <div className="text-[#9AA4B2] mb-1">
                Row {inspectedRow} bitwise OR preview
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[#E6EAF0]">
                {rowOrPreview.map((entry, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 && (
                      <span className="text-[#D99B26] font-semibold">
                        {entry.cc ? '|' : '→'}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2.5 h-2.5 rounded-[2px] border border-white/25"
                        style={{ backgroundColor: palette[entry.color] || '#000' }}
                      />
                      <span>
                        {entry.color}
                        <span className="text-[#6F7A8A]">
                          ({formatBinaryByte(entry.color, 4)})
                        </span>
                      </span>
                    </span>
                  </React.Fragment>
                ))}
                <span className="text-[#6F7A8A]">=</span>
                {(() => {
                  const res = rowOrPreview[rowOrPreview.length - 1].result;
                  return (
                    <span className="inline-flex items-center gap-1 text-[#D99B26] font-semibold">
                      <span
                        className="w-2.5 h-2.5 rounded-[2px] border border-white/40"
                        style={{ backgroundColor: palette[res] || '#000' }}
                      />
                      {res} ({formatBinaryByte(res, 4)})
                    </span>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Per-row color + CC matrix */}
          <div className="flex flex-col gap-0.5 max-h-56 overflow-y-auto studio-scroll pr-0.5 font-mono text-[10px] tabular-nums">
            <div className="grid grid-cols-[28px_1fr_42px_40px] items-center px-1.5 py-0.5 text-[#6F7A8A] border-b border-[#2A2F38]">
              <span>Row</span>
              <span>Color</span>
              <span className="text-center">CC OR</span>
              <span className="text-right">Byte</span>
            </div>
            {Array.from({ length: profile.height }, (_, y) => {
              const colorIdx = (activeLayer.rowColors[y] ?? activeLayer.spriteColor) & 0x0f;
              const cc = Boolean(activeLayer.rowCC[y]);
              const byte = encodeSpriteMode2ColorByte(activeLayer, y);
              const isHover = hoverRow === y;
              return (
                <div
                  key={y}
                  className={`grid grid-cols-[28px_1fr_42px_40px] items-center px-1.5 py-1 rounded ${
                    isHover ? 'bg-[#2A2F38]/70' : 'hover:bg-[#1E222A]'
                  }`}
                >
                  <span className="text-[#8B95A5]">{y.toString().padStart(2, '0')}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSetRowColor(activeLayer.id, y, primaryColor & 0x0f)}
                      title={`Click to set Row ${y} color to #${primaryColor & 0x0f}`}
                      className="w-4 h-3.5 rounded-[2px] border border-white/25 shrink-0"
                      style={{ backgroundColor: palette[colorIdx] || '#000' }}
                    />
                    <select
                      aria-label={`Row ${y} color index`}
                      value={colorIdx}
                      onChange={(e) => onSetRowColor(activeLayer.id, y, Number(e.target.value))}
                      className="bg-[#111317] border border-[#2A2F38] rounded px-1 py-0.5 text-[10px] text-[#E6EAF0] w-11"
                    >
                      {Array.from({ length: 16 }, (_, ci) => (
                        <option key={ci} value={ci}>
                          {ci}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => onToggleRowCC(activeLayer.id, y)}
                      title={`Toggle CC bit (0x40) on row ${y}`}
                      className={`w-8 h-4 rounded-[3px] text-[9px] font-semibold transition-colors ${
                        cc
                          ? 'bg-[#D99B26] text-[#111317]'
                          : 'bg-[#111317] text-[#6F7A8A] border border-[#2A2F38] hover:text-[#E6EAF0]'
                      }`}
                    >
                      {cc ? '1' : '0'}
                    </button>
                  </div>
                  <span className="text-right text-[#C6CDD8]">{formatHexByte(byte).slice(2)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

function computeRowOrSummary(layers: EditorLayer[], y: number) {
  const visible = layers.filter((l) => l.visible);
  let running = 0;
  return visible.map((l, idx) => {
    const color = (l.rowColors[y] ?? l.spriteColor) & 0x0f;
    const cc = Boolean(l.rowCC[y]);
    if (idx === 0) {
      running = color;
    } else {
      running = cc && running !== 0 ? (running | color) & 0x0f : color;
    }
    return {
      name: l.name,
      color,
      cc,
      result: running,
    };
  });
}
