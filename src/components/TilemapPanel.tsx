import React, { useMemo } from 'react';
import { AlertTriangle, Check, Copy, Grid, Trash2 } from 'lucide-react';
import type { EditorProfile, TileRowClash, TileStamp } from '../types/editor';
import { formatHexByte } from '../data/palettes';

interface TilemapPanelProps {
  profile: EditorProfile;
  palette: string[];
  composed: Uint8Array;
  activeTile: { tx: number; ty: number };
  clashes: TileRowClash[];
  showClashOverlay: boolean;
  onToggleClashOverlay: () => void;
  strictTileMode: boolean;
  onToggleStrictTileMode: () => void;
  stamps: TileStamp[];
  activeStampId: string | null;
  onCaptureTileStamp: () => void;
  onSelectStamp: (id: string | null) => void;
  onDeleteStamp: (id: string) => void;
  onAutoFixClashes: () => void;
}

export const TilemapPanel: React.FC<TilemapPanelProps> = ({
  profile,
  palette,
  composed,
  activeTile,
  clashes,
  showClashOverlay,
  onToggleClashOverlay,
  strictTileMode,
  onToggleStrictTileMode,
  stamps,
  activeStampId,
  onCaptureTileStamp,
  onSelectStamp,
  onDeleteStamp,
  onAutoFixClashes,
}) => {
  const tileRows = useMemo(() => {
    const startX = activeTile.tx * 8;
    const startY = activeTile.ty * 8;
    const rows: {
      row: number;
      fg: number;
      bg: number;
      unique: number[];
      patByte: number;
      ctByte: number;
    }[] = [];

    for (let r = 0; r < 8; r++) {
      const y = startY + r;
      const counts = new Map<number, number>();
      for (let dx = 0; dx < 8; dx++) {
        const c = composed[y * profile.width + startX + dx] & 0x0f;
        counts.set(c, (counts.get(c) || 0) + 1);
      }
      const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
      const bg = sorted[0]?.[0] ?? 0;
      const fg = sorted[1]?.[0] ?? bg;
      let patByte = 0;
      for (let dx = 0; dx < 8; dx++) {
        const c = composed[y * profile.width + startX + dx] & 0x0f;
        if (c === fg && fg !== bg) patByte |= 1 << (7 - dx);
      }
      rows.push({
        row: r,
        fg,
        bg,
        unique: Array.from(counts.keys()).sort((a, b) => a - b),
        patByte,
        ctByte: ((fg & 0x0f) << 4) | (bg & 0x0f),
      });
    }
    return rows;
  }, [composed, profile.width, activeTile]);

  return (
    <div className="flex flex-col gap-3 p-3.5 border-t border-[#2A2F38]">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#E6EAF0]">
          <Grid className="w-3.5 h-3.5 text-[#9AA4B2]" />
          <span>Tile Map (8×1 row rule)</span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#6F7A8A]">
          T{activeTile.tx},{activeTile.ty}
        </span>
      </div>

      {/* Rules toggles */}
      <div className="flex flex-col gap-1.5 text-[11px]">
        <label className="flex items-center justify-between gap-2 text-[#C6CDD8] cursor-pointer">
          <span>Enforce 2 colors per 8×1 row</span>
          <input
            type="checkbox"
            checked={strictTileMode}
            onChange={onToggleStrictTileMode}
            className="accent-[#D99B26]"
          />
        </label>
        <label className="flex items-center justify-between gap-2 text-[#C6CDD8] cursor-pointer">
          <span>Highlight row clashes</span>
          <input
            type="checkbox"
            checked={showClashOverlay}
            onChange={onToggleClashOverlay}
            className="accent-[#D99B26]"
          />
        </label>
      </div>

      {/* Clash status */}
      <div
        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-[11px] border ${
          clashes.length > 0
            ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FCA5A5]'
            : 'bg-[#111317] border-[#2A2F38] text-[#9AA4B2]'
        }`}
      >
        <span className="flex items-center gap-1.5">
          {clashes.length > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#F87171] shrink-0" />
          ) : (
            <Check className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
          )}
          <span className="tabular-nums">
            {clashes.length > 0
              ? `${clashes.length} clash row${clashes.length === 1 ? '' : 's'} detected`
              : 'Hardware valid (≤2 colors/row)'}
          </span>
        </span>
        {clashes.length > 0 && (
          <button
            type="button"
            onClick={onAutoFixClashes}
            className="text-[10px] font-medium text-[#E6EAF0] underline hover:text-[#D99B26] whitespace-nowrap"
          >
            Fix
          </button>
        )}
      </div>

      {/* Active 8x8 tile row bytes */}
      <div className="flex flex-col gap-0.5 font-mono text-[10px] tabular-nums">
        <div className="grid grid-cols-[24px_1fr_40px_40px] px-1.5 py-0.5 text-[#6F7A8A] border-b border-[#2A2F38]">
          <span>R</span>
          <span>FG / BG</span>
          <span className="text-right">PGT</span>
          <span className="text-right">CT</span>
        </div>
        {tileRows.map((tr) => {
          const isClash = tr.unique.length > 2;
          return (
            <div
              key={tr.row}
              className={`grid grid-cols-[24px_1fr_40px_40px] items-center px-1.5 py-0.5 rounded ${
                isClash ? 'bg-[#EF4444]/15 text-[#FCA5A5]' : 'text-[#C6CDD8]'
              }`}
            >
              <span className="text-[#6F7A8A]">{tr.row}</span>
              <span className="flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-[2px] border border-white/20"
                  style={{ backgroundColor: palette[tr.fg] || '#000' }}
                />
                <span>{tr.fg}</span>
                <span className="text-[#6F7A8A]">/</span>
                <span
                  className="w-2.5 h-2.5 rounded-[2px] border border-white/20"
                  style={{ backgroundColor: palette[tr.bg] || '#000' }}
                />
                <span>{tr.bg}</span>
                {isClash && <span className="text-[#F87171]">({tr.unique.length})</span>}
              </span>
              <span className="text-right text-[#9AA4B2]">{formatHexByte(tr.patByte).slice(2)}</span>
              <span className="text-right text-[#E6EAF0]">{formatHexByte(tr.ctByte).slice(2)}</span>
            </div>
          );
        })}
      </div>

      {/* Tile stamp library */}
      <div className="pt-2 border-t border-[#2A2F38] flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[#9AA4B2]">Tile stamps</span>
          <button
            type="button"
            onClick={onCaptureTileStamp}
            className="px-2 py-0.5 rounded text-[11px] bg-[#20242B] border border-[#2A2F38] text-[#E6EAF0] hover:border-[#D99B26]/60 flex items-center gap-1"
          >
            <Copy className="w-3 h-3" />
            Capture T{activeTile.tx},{activeTile.ty}
          </button>
        </div>

        {stamps.length === 0 ? (
          <p className="text-[11px] text-[#6F7A8A]">
            Click a tile on canvas and capture it here to stamp across the map.
          </p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5">
            {stamps.map((stamp) => {
              const selected = activeStampId === stamp.id;
              return (
                <div
                  key={stamp.id}
                  className={`relative group rounded border p-1 cursor-pointer ${
                    selected
                      ? 'border-[#D99B26] bg-[#D99B26]/10'
                      : 'border-[#2A2F38] bg-[#111317] hover:border-[#3A4250]'
                  }`}
                  onClick={() => onSelectStamp(selected ? null : stamp.id)}
                >
                  <MiniTilePreview pixels={stamp.pixels} palette={palette} />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteStamp(stamp.id);
                    }}
                    title="Delete stamp"
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#181B20] border border-[#2A2F38] text-[#9AA4B2] hover:text-[#F87171] hidden group-hover:flex items-center justify-center"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const MiniTilePreview: React.FC<{ pixels: Uint8Array; palette: string[] }> = ({ pixels, palette }) => {
  return (
    <div className="grid grid-cols-8 aspect-square w-full overflow-hidden rounded-[2px]">
      {Array.from(pixels).map((c, idx) => (
        <span key={idx} style={{ backgroundColor: palette[c] || '#000' }} />
      ))}
    </div>
  );
};
