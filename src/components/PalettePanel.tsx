import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Download, Plus, Trash2 } from 'lucide-react';
import type { EditorProfile, PalettePreset } from '../types/editor';
import {
  BUILT_IN_PALETTES,
  buildPalettePresetNumberMap,
  formatBinaryByte,
  formatHexByte,
  formatV9938PaletteBytes,
  grb332IndexToLevels,
  hexToRgb,
  hexToRgb333,
  rgb333ToHex,
  rgbToHex,
} from '../data/palettes';
import { downloadText, generateGplPalette } from '../utils/exporters';

interface PalettePanelProps {
  profile: EditorProfile;
  palette: string[];
  rgb333: [number, number, number][];
  primaryColor: number;
  secondaryColor: number;
  onSelectPrimary: (idx: number) => void;
  onSelectSecondary: (idx: number) => void;
  onSwapColors: () => void;
  onUpdateColorRgb333: (idx: number, r3: number, g3: number, b3: number) => void;
  onUpdateColorHex: (idx: number, hex: string) => void;
  onReorderColors: (fromIdx: number, toIdx: number) => void;
  activePalettePresetId: string;
  onLoadPalettePreset: (preset: PalettePreset) => void;
  customPalettes: PalettePreset[];
  onSaveCustomPalette: (name: string) => void;
  onDeleteCustomPalette: (id: string) => void;
}

export const PalettePanel: React.FC<PalettePanelProps> = ({
  profile,
  palette,
  rgb333,
  primaryColor,
  secondaryColor,
  onSelectPrimary,
  onSelectSecondary,
  onSwapColors,
  onUpdateColorRgb333,
  onUpdateColorHex,
  onReorderColors,
  activePalettePresetId,
  onLoadPalettePreset,
  customPalettes,
  onSaveCustomPalette,
  onDeleteCustomPalette,
}) => {
  const [saveName, setSaveName] = useState('');
  const [showSave, setShowSave] = useState(false);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const isFixedMsx1 = profile.paletteType === 'msx1_fixed';
  const isScreen8 = profile.paletteType === 'msx2_rgb332';
  const isRgb333 = profile.paletteType === 'v9938_rgb333';
  const isScreen6 = profile.id === 'msx2-screen6';
  const isTopDownSprite = profile.constraintMode === 'sprite_topdown';

  const paletteNumberMap = useMemo(
    () => buildPalettePresetNumberMap(customPalettes),
    [customPalettes]
  );

  const activeIndex = Math.min(primaryColor, palette.length - 1);
  const activeHex = palette[activeIndex] || '#000000';
  const activeRgb333 = rgb333[activeIndex] || hexToRgb333(activeHex);
  const activeRgb8 = hexToRgb(activeHex);
  const screen8Info = isScreen8 ? grb332IndexToLevels(activeIndex) : null;
  const v9938Bytes = isRgb333
    ? formatV9938PaletteBytes(activeRgb333[0], activeRgb333[1], activeRgb333[2])
    : null;

  const compatiblePresets = useMemo(() => {
    if (isScreen8) {
      return BUILT_IN_PALETTES.filter((p) => p.id === 'msx2-screen8-grb332');
    }
    const all = [...BUILT_IN_PALETTES, ...customPalettes];
    return all.filter((p) => {
      if (p.type === 'msx2_rgb332') return false;
      if (p.id === 'screen6-4' && !isScreen6) return false;
      return true;
    });
  }, [customPalettes, isScreen8, isScreen6]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = saveName.trim();
    if (!trimmed) return;
    onSaveCustomPalette(trimmed);
    setSaveName('');
    setShowSave(false);
  };

  return (
    <div className="flex flex-col gap-3 p-3.5">
      {/* Primary / Secondary active pair */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="relative w-12 h-9 shrink-0">
            <button
              type="button"
              onClick={onSwapColors}
              title={`Secondary color #${secondaryColor} (${palette[secondaryColor]})`}
              className="absolute right-0 bottom-0 w-7 h-6 rounded-[3px] border border-[#3E4654]"
              style={{ backgroundColor: palette[secondaryColor] || '#000000' }}
            />
            <div
              title={`Primary color #${primaryColor} (${activeHex})`}
              className="absolute left-0 top-0 w-8 h-7 rounded-[3px] border-2 border-[#E6EAF0] shadow-sm"
              style={{ backgroundColor: activeHex }}
            />
          </div>
          <div className="leading-tight">
            <div className="text-xs font-medium text-[#E6EAF0] font-mono tabular-nums">
              #{activeIndex}{' '}
              <span className="text-[#9AA4B2] font-normal">{activeHex}</span>
            </div>
            <div className="text-[11px] text-[#6F7A8A]">
              {isScreen8
                ? 'GRB 3:3:2 fixed 256'
                : isFixedMsx1
                ? 'TMS9918A fixed 16'
                : isRgb333
                ? 'V9938 RGB333 (512 colors)'
                : 'Custom RGB palette'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onSwapColors}
          title="Swap Primary & Secondary (X)"
          aria-label="Swap colors"
          className="w-7 h-7 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Swatch grid */}
      <div
        className={`grid gap-[2px] bg-[#111317] p-1 rounded border border-[#2A2F38] ${
          isScreen8 ? 'grid-cols-16' : palette.length <= 4 ? 'grid-cols-4' : 'grid-cols-8'
        }`}
        onContextMenu={(e) => e.preventDefault()}
      >
        {palette.map((hex, idx) => {
          const isPrimary = idx === primaryColor;
          const isSecondary = idx === secondaryColor;
          const isDragging = dragFromIdx === idx;
          const isDropTarget = dragOverIdx === idx && dragFromIdx !== null && dragFromIdx !== idx;
          return (
            <button
              key={idx}
              type="button"
              draggable={!isScreen8}
              onDragStart={(e) => {
                if (isScreen8) return;
                setDragFromIdx(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(idx));
              }}
              onDragOver={(e) => {
                if (isScreen8 || dragFromIdx === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverIdx !== idx) setDragOverIdx(idx);
              }}
              onDragLeave={() => {
                if (dragOverIdx === idx) setDragOverIdx(null);
              }}
              onDrop={(e) => {
                if (isScreen8) return;
                e.preventDefault();
                const fromRaw = e.dataTransfer.getData('text/plain');
                const fromIdx = dragFromIdx !== null ? dragFromIdx : parseInt(fromRaw, 10);
                setDragFromIdx(null);
                setDragOverIdx(null);
                if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
                  onReorderColors(fromIdx, idx);
                }
              }}
              onDragEnd={() => {
                setDragFromIdx(null);
                setDragOverIdx(null);
              }}
              onClick={() => onSelectPrimary(idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                onSelectSecondary(idx);
              }}
              title={`#${idx} (${formatHexByte(idx)}) ${hex}${
                idx === 0 ? ' · Index 0 (transparent on sprites)' : ''
              }${!isScreen8 ? ' · Drag to swap' : ''}`}
              aria-label={`Color index ${idx} ${hex}`}
              className={`relative ${
                isScreen8 ? 'h-[14px]' : palette.length <= 4 ? 'h-9' : 'h-7'
              } rounded-[2px] transition-transform ${
                !isScreen8 ? 'cursor-grab active:cursor-grabbing' : ''
              } ${isDragging ? 'opacity-40 scale-95' : ''} ${
                isDropTarget
                  ? 'ring-2 ring-[#4ADE80] scale-105 z-20'
                  : isPrimary
                  ? 'ring-2 ring-[#E6EAF0] z-10'
                  : isSecondary
                  ? 'ring-2 ring-[#D99B26] z-10'
                  : 'hover:ring-1 hover:ring-white/40'
              }`}
              style={{ backgroundColor: hex }}
            >
              {!isScreen8 && idx === 0 && (
                <span className="absolute inset-0 flex items-center justify-center text-[9px] font-mono text-white/75 drop-shadow">
                  0
                </span>
              )}
              {!isScreen8 && idx !== 0 && (
                <span
                  className={`absolute bottom-0.5 right-1 text-[8px] font-mono leading-none ${
                    isLightColor(hex) ? 'text-black/65' : 'text-white/70'
                  }`}
                >
                  {idx}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SCREEN 8 GRB332 Inspector */}
      {isScreen8 && screen8Info && (
        <div className="pt-1 border-t border-[#2A2F38] flex flex-col gap-1.5 text-[11px] font-mono tabular-nums">
          <div className="flex items-center justify-between text-[#9AA4B2]">
            <span>Byte {formatHexByte(activeIndex)}</span>
            <span className="text-[#E6EAF0]">{formatBinaryByte(activeIndex)}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="bg-[#111317] border border-[#2A2F38] rounded py-1">
              <div className="text-[#6F7A8A] text-[10px]">G (3b)</div>
              <div className="text-[#86EFAC]">{screen8Info.g}/7</div>
            </div>
            <div className="bg-[#111317] border border-[#2A2F38] rounded py-1">
              <div className="text-[#6F7A8A] text-[10px]">R (3b)</div>
              <div className="text-[#FCA5A5]">{screen8Info.r}/7</div>
            </div>
            <div className="bg-[#111317] border border-[#2A2F38] rounded py-1">
              <div className="text-[#6F7A8A] text-[10px]">B (2b)</div>
              <div className="text-[#93C5FD]">{screen8Info.b}/3</div>
            </div>
          </div>
        </div>
      )}

      {/* Editable RGB333 sliders (MSX2 V9938) */}
      {isRgb333 && (
        <div className="pt-2 border-t border-[#2A2F38] flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#9AA4B2]">Edit index #{activeIndex} (RGB333)</span>
            {v9938Bytes && (
              <span className="font-mono text-[#6F7A8A] tabular-nums">
                {formatHexByte(v9938Bytes[0])}, {formatHexByte(v9938Bytes[1])}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1.5 text-[11px] font-mono tabular-nums">
            <ChannelRow
              label="R"
              colorClass="text-[#F87171]"
              value={activeRgb333[0]}
              max={7}
              onChange={(v) => onUpdateColorRgb333(activeIndex, v, activeRgb333[1], activeRgb333[2])}
            />
            <ChannelRow
              label="G"
              colorClass="text-[#4ADE80]"
              value={activeRgb333[1]}
              max={7}
              onChange={(v) => onUpdateColorRgb333(activeIndex, activeRgb333[0], v, activeRgb333[2])}
            />
            <ChannelRow
              label="B"
              colorClass="text-[#60A5FA]"
              value={activeRgb333[2]}
              max={7}
              onChange={(v) => onUpdateColorRgb333(activeIndex, activeRgb333[0], activeRgb333[1], v)}
            />
          </div>
        </div>
      )}

      {/* Custom 24-bit RGB editor */}
      {profile.paletteType === 'custom_rgb888' && (
        <div className="pt-2 border-t border-[#2A2F38] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9AA4B2]">Edit index #{activeIndex}</span>
            <label className="flex items-center gap-1.5 font-mono text-[#E6EAF0]">
              <input
                type="color"
                value={activeHex}
                onChange={(e) => onUpdateColorHex(activeIndex, e.target.value.toUpperCase())}
                className="w-5 h-5 bg-transparent border-0 p-0 cursor-pointer"
              />
              {activeHex}
            </label>
          </div>
          <div className="flex flex-col gap-1.5 text-[11px] font-mono tabular-nums">
            <ChannelRow
              label="R"
              colorClass="text-[#F87171]"
              value={activeRgb8[0]}
              max={255}
              onChange={(v) => onUpdateColorHex(activeIndex, rgbToHex(v, activeRgb8[1], activeRgb8[2]))}
            />
            <ChannelRow
              label="G"
              colorClass="text-[#4ADE80]"
              value={activeRgb8[1]}
              max={255}
              onChange={(v) => onUpdateColorHex(activeIndex, rgbToHex(activeRgb8[0], v, activeRgb8[2]))}
            />
            <ChannelRow
              label="B"
              colorClass="text-[#60A5FA]"
              value={activeRgb8[2]}
              max={255}
              onChange={(v) => onUpdateColorHex(activeIndex, rgbToHex(activeRgb8[0], activeRgb8[1], v))}
            />
          </div>
        </div>
      )}

      {/* Presets & Custom Palette Save/Export */}
      <div className="pt-2 border-t border-[#2A2F38] flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[#9AA4B2]">Palette preset</span>
          <div className="flex items-center gap-1">
            {!isScreen8 && (
              <button
                type="button"
                onClick={() => setShowSave((s) => !s)}
                title="Save current palette as custom preset"
                className="px-1.5 py-0.5 rounded text-[11px] text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                Save
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadText(
                  generateGplPalette(profile.name, palette),
                  `${profile.id}-palette.gpl`
                )
              }
              title="Download GIMP .GPL palette"
              className="px-1.5 py-0.5 rounded text-[11px] text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              GPL
            </button>
          </div>
        </div>

        {showSave && (
          <form onSubmit={handleSave} className="flex items-center gap-1.5">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="Custom palette name"
              className="flex-1 min-w-0 h-7 px-2 rounded bg-[#111317] border border-[#2A2F38] text-xs text-[#E6EAF0] placeholder-[#5A6473]"
            />
            <button
              type="submit"
              className="h-7 px-2.5 rounded bg-[#D99B26] text-[#111317] text-xs font-medium hover:bg-[#E8AE3B]"
            >
              Save
            </button>
          </form>
        )}

        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto studio-scroll pr-0.5">
          {compatiblePresets.map((preset) => {
            const isActive = preset.id === activePalettePresetId;
            const presetNumber = paletteNumberMap.get(preset.id);
            const displayName =
              isTopDownSprite && presetNumber !== undefined
                ? `${presetNumber} - ${preset.name}`
                : preset.name;
            return (
              <div
                key={preset.id}
                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded group transition-colors ${
                  isActive
                    ? 'bg-[#232830] ring-1 ring-[#D99B26]/60'
                    : 'hover:bg-[#232830]'
                }`}
              >
                <button
                  type="button"
                  disabled={isScreen8}
                  onClick={() => onLoadPalettePreset(preset)}
                  title={displayName}
                  className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left disabled:cursor-default"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`text-xs truncate ${
                        isActive ? 'text-[#E6EAF0] font-medium' : 'text-[#C6CDD8] group-hover:text-[#E6EAF0]'
                      }`}
                    >
                      {displayName}
                    </span>
                    {preset.readOnly && !isScreen8 && (
                      <span className="text-[10px] text-[#6F7A8A] shrink-0">RO</span>
                    )}
                  </span>
                  <span className="flex shrink-0 gap-[1px]">
                    {preset.colors.slice(0, isScreen8 ? 8 : Math.min(8, preset.colors.length)).map((c, i) => (
                      <span
                        key={i}
                        className="w-2.5 h-3 rounded-[1px]"
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </span>
                </button>
                {preset.isCustom && !isScreen8 && (
                  <button
                    type="button"
                    onClick={() => onDeleteCustomPalette(preset.id)}
                    title="Delete custom palette"
                    aria-label={`Delete ${preset.name}`}
                    className="text-[#6F7A8A] hover:text-[#F87171] p-0.5"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {isScreen8 && (
          <p className="text-[11px] text-[#6F7A8A] leading-relaxed">
            SCREEN 8 uses a single fixed 256-color GRB 3:3:2 palette. It cannot be edited, reordered, or replaced.
          </p>
        )}
        {isRgb333 && (
          <p className="text-[11px] text-[#6F7A8A] leading-relaxed">
            Drag swatches to swap positions. Editing a read-only preset automatically saves a changed copy.
          </p>
        )}
        {isFixedMsx1 && (
          <p className="text-[11px] text-[#6F7A8A] leading-relaxed">
            TMS9918A colors are fixed hardware values. Dragging swatches saves a reordered changed copy without altering the read-only preset.
          </p>
        )}
      </div>
    </div>
  );
};

interface ChannelRowProps {
  label: string;
  colorClass: string;
  value: number;
  max: number;
  onChange: (val: number) => void;
}

const ChannelRow: React.FC<ChannelRowProps> = ({ label, colorClass, value, max, onChange }) => (
  <label className="flex items-center gap-2">
    <span className={`w-3 font-semibold ${colorClass}`}>{label}</span>
    <input
      type="range"
      min={0}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="flex-1 channel-slider"
    />
    <span className="w-6 text-right text-[#E6EAF0]">{value}</span>
  </label>
);

function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150;
}

export { rgb333ToHex };
