import React, { useEffect, useState } from 'react';
import {
  Check,
  Circle,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  LayoutGrid,
  Minus,
  Move,
  MoveDown,
  MoveLeft,
  MoveRight,
  MoveUp,
  PaintBucket,
  Pencil,
  Pipette,
  Redo2,
  Square,
  Trash2,
  Undo2,
  Unlink,
  BoxSelect,
} from 'lucide-react';
import type { ToolId } from '../types/editor';

interface ToolRailProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  brushSize: number;
  onChangeBrushSize: (size: number) => void;
  shapeFilled: boolean;
  onToggleShapeFilled: () => void;
  showPixelGrid: boolean;
  onTogglePixelGrid: () => void;
  showTileGrid: boolean;
  onToggleTileGrid: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onShiftH: (dx: -1 | 1) => void;
  onShiftV: (dy: -1 | 1) => void;
  onClearLayer: () => void;
  isSpriteMode: boolean;
  isMultiPatternMode?: boolean;
  attachedCount?: number;
  onDetachAllPatterns?: () => void;
}

const TOOL_ITEMS: { id: ToolId; label: string; key: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'pencil', label: 'Pencil', key: 'B', icon: Pencil },
  { id: 'eraser', label: 'Eraser', key: 'E', icon: Eraser },
  { id: 'fill', label: 'Fill', key: 'G', icon: PaintBucket },
  { id: 'line', label: 'Line', key: 'L', icon: Minus },
  { id: 'rect', label: 'Shape', key: 'R/C', icon: Square },
  { id: 'eyedropper', label: 'Color Picker', key: 'I', icon: Pipette },
  { id: 'select', label: 'Select', key: 'M', icon: BoxSelect },
];

export const ToolRail: React.FC<ToolRailProps> = ({
  activeTool,
  onSelectTool,
  brushSize,
  onChangeBrushSize,
  shapeFilled,
  onToggleShapeFilled,
  showPixelGrid,
  onTogglePixelGrid,
  showTileGrid,
  onToggleTileGrid,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onFlipH,
  onFlipV,
  onShiftH,
  onShiftV,
  onClearLayer,
  isSpriteMode,
  isMultiPatternMode = false,
  attachedCount = 0,
  onDetachAllPatterns,
}) => {
  const [shapeTool, setShapeTool] = useState<'rect' | 'circle'>('rect');
  const [shiftDir, setShiftDir] = useState<'left' | 'right'>('left');
  const [shiftVDir, setShiftVDir] = useState<'up' | 'down'>('up');
  const [contextMenu, setContextMenu] = useState<{
    kind: 'shape' | 'shiftH' | 'shiftV' | 'movePattern';
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (activeTool === 'rect' || activeTool === 'circle') {
      setShapeTool(activeTool);
    }
  }, [activeTool]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  const openMenu = (kind: 'shape' | 'shiftH' | 'shiftV' | 'movePattern', e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setContextMenu({
      kind,
      x: Math.round(rect.right + 6),
      y: Math.round(rect.top),
    });
  };

  const ShapeIcon = shapeTool === 'circle' ? Circle : Square;
  const ShiftIcon = shiftDir === 'right' ? MoveRight : MoveLeft;
  const ShiftVIcon = shiftVDir === 'down' ? MoveDown : MoveUp;

  return (
    <aside
      aria-label="Drawing tools"
      className="w-[56px] shrink-0 bg-[#181B20] border-r border-[#2A2F38] flex flex-col items-center py-2.5 gap-1 overflow-y-auto studio-scroll select-none"
    >
      {/* Primary drawing tools */}
      <div className="flex flex-col items-center gap-1">
        {TOOL_ITEMS.map(({ id, label, key, icon: Icon }) => {
          if (id === 'rect') {
            const active = activeTool === 'rect' || activeTool === 'circle';
            const shapeLabel = shapeTool === 'circle' ? 'Circle (C)' : 'Rectangle (R)';
            return (
              <button
                key="shape"
                type="button"
                onClick={() => onSelectTool(shapeTool)}
                onContextMenu={(e) => openMenu('shape', e)}
                title={`${shapeLabel} — Right-click to switch`}
                aria-label={`${shapeLabel} — Right-click to switch`}
                aria-pressed={active}
                aria-haspopup="menu"
                className={`relative w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
                  active
                    ? 'bg-[#D99B26] text-[#111317]'
                    : 'text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]'
                }`}
              >
                <ShapeIcon className="w-[18px] h-[18px]" />
                <span
                  aria-hidden="true"
                  className={`absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] ${
                    active ? 'border-b-[#111317]/75' : 'border-b-[#6F7A8A]'
                  }`}
                />
              </button>
            );
          }

          const active = activeTool === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTool(id)}
              title={`${label} (${key})`}
              aria-label={`${label} (${key})`}
              aria-pressed={active}
              className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
                active
                  ? 'bg-[#D99B26] text-[#111317]'
                  : 'text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
            </button>
          );
        })}

        {isMultiPatternMode && (
          <button
            type="button"
            onClick={() => onSelectTool('move-pattern')}
            onContextMenu={(e) => openMenu('movePattern', e)}
            title="Move / Detach Patterns (V) — Right-click to detach all"
            aria-label="Move / Detach Patterns (V) — Right-click to detach all"
            aria-pressed={activeTool === 'move-pattern'}
            aria-haspopup="menu"
            className={`relative w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
              activeTool === 'move-pattern'
                ? 'bg-[#D99B26] text-[#111317]'
                : 'text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]'
            }`}
          >
            <Move className="w-[18px] h-[18px]" />
            <span
              aria-hidden="true"
              className={`absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] ${
                activeTool === 'move-pattern' ? 'border-b-[#111317]/75' : 'border-b-[#6F7A8A]'
              }`}
            />
          </button>
        )}

        {/* Shift horizontally (reclaimed space from combining Rectangle/Circle) */}
        <button
          type="button"
          onClick={() => onShiftH(shiftDir === 'left' ? -1 : 1)}
          onContextMenu={(e) => openMenu('shiftH', e)}
          title={`Shift ${shiftDir} 1px — Right-click to switch`}
          aria-label={`Shift ${shiftDir} 1px — Right-click to switch`}
          aria-haspopup="menu"
          className="relative w-10 h-10 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] active:bg-[#D99B26] active:text-[#111317] transition-colors"
        >
          <ShiftIcon className="w-[18px] h-[18px]" />
          <span
            aria-hidden="true"
            className="absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] border-b-[#6F7A8A]"
          />
        </button>

        {/* Shift vertically */}
        <button
          type="button"
          onClick={() => onShiftV(shiftVDir === 'up' ? -1 : 1)}
          onContextMenu={(e) => openMenu('shiftV', e)}
          title={`Shift ${shiftVDir} 1px — Right-click to switch`}
          aria-label={`Shift ${shiftVDir} 1px — Right-click to switch`}
          aria-haspopup="menu"
          className="relative w-10 h-10 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] active:bg-[#D99B26] active:text-[#111317] transition-colors"
        >
          <ShiftVIcon className="w-[18px] h-[18px]" />
          <span
            aria-hidden="true"
            className="absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] border-b-[#6F7A8A]"
          />
        </button>
      </div>

      {/* Contextual brush size / fill mode */}
      <div className="w-8 h-px bg-[#2A2F38] my-1.5" />

      {(activeTool === 'rect' || activeTool === 'circle') && (
        <button
          type="button"
          onClick={onToggleShapeFilled}
          title={shapeFilled ? 'Filled shape (click for outline)' : 'Outline shape (click for filled)'}
          aria-label="Toggle filled shape"
          className={`w-10 h-8 rounded-md flex items-center justify-center text-[11px] font-mono transition-colors ${
            shapeFilled
              ? 'bg-[#2A2F38] text-[#E6EAF0] border border-[#D99B26]/60'
              : 'text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] border border-transparent'
          }`}
        >
          {shapeFilled ? 'Fill' : 'Line'}
        </button>
      )}

      {!isSpriteMode && (activeTool === 'pencil' || activeTool === 'eraser') && (
        <div className="flex flex-col items-center gap-0.5 py-0.5">
          {[1, 2, 3, 4].map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => onChangeBrushSize(sz)}
              title={`Brush size ${sz}px`}
              aria-label={`Brush size ${sz}px`}
              className={`w-9 h-6 rounded flex items-center justify-center text-[10px] font-mono tabular-nums transition-colors ${
                brushSize === sz
                  ? 'bg-[#2C333F] text-[#D99B26]'
                  : 'text-[#8B95A5] hover:text-[#E6EAF0] hover:bg-[#232830]'
              }`}
            >
              {sz}px
            </button>
          ))}
        </div>
      )}

      {/* Symmetry & Grid toggles */}
      <div className="flex flex-col items-center gap-1 mt-0.5">
        <button
          type="button"
          onClick={onFlipH}
          title="Mirror horizontally"
          aria-label="Mirror horizontally"
          className="w-10 h-9 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] active:bg-[#D99B26] active:text-[#111317] transition-colors"
        >
          <FlipHorizontal2 className="w-[17px] h-[17px]" />
        </button>
        <button
          type="button"
          onClick={onFlipV}
          title="Mirror vertically"
          aria-label="Mirror vertically"
          className="w-10 h-9 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] active:bg-[#D99B26] active:text-[#111317] transition-colors"
        >
          <FlipVertical2 className="w-[17px] h-[17px]" />
        </button>
        <button
          type="button"
          onClick={onTogglePixelGrid}
          title="Toggle pixel grid (#)"
          aria-label="Toggle pixel grid"
          aria-pressed={showPixelGrid}
          className={`w-10 h-9 rounded-md flex items-center justify-center transition-colors ${
            showPixelGrid ? 'bg-[#2A2F38] text-[#D99B26]' : 'text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]'
          }`}
        >
          <Grid3x3 className="w-[17px] h-[17px]" />
        </button>
        <button
          type="button"
          onClick={onToggleTileGrid}
          title="Toggle 8×8 tile / quadrant grid"
          aria-label="Toggle 8×8 tile grid"
          aria-pressed={showTileGrid}
          className={`w-10 h-9 rounded-md flex items-center justify-center transition-colors ${
            showTileGrid ? 'bg-[#2A2F38] text-[#D99B26]' : 'text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]'
          }`}
        >
          <LayoutGrid className="w-[17px] h-[17px]" />
        </button>
      </div>

      {/* Bottom history & clear */}
      <div className="mt-auto flex flex-col items-center gap-1 pt-2 border-t border-[#2A2F38] w-full">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl/Cmd+Z)"
          aria-label="Undo"
          className="w-10 h-8 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Undo2 className="w-[16px] h-[16px]" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl/Cmd+Shift+Z)"
          aria-label="Redo"
          className="w-10 h-8 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830] disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Redo2 className="w-[16px] h-[16px]" />
        </button>
        <button
          type="button"
          onClick={onClearLayer}
          title="Clear active layer"
          aria-label="Clear active layer"
          className="w-10 h-8 rounded-md flex items-center justify-center text-[#9AA4B2] hover:text-[#E56B6F] hover:bg-[#232830] transition-colors"
        >
          <Trash2 className="w-[15px] h-[15px]" />
        </button>
      </div>

      {/* Right-click context menu for combined Shape & Shift Horizontally tools */}
      {contextMenu && (
        <div
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 min-w-[156px] p-1 rounded-md bg-[#1D2128] border border-[#323945] shadow-xl flex flex-col gap-0.5 text-xs"
        >
          {contextMenu.kind === 'shape' ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShapeTool('rect');
                  onSelectTool('rect');
                  setContextMenu(null);
                }}
                className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B]"
              >
                <span className="flex items-center gap-2">
                  <Square className="w-3.5 h-3.5 text-[#9AA4B2]" />
                  Rectangle
                  <span className="text-[10px] font-mono text-[#6F7A8A]">R</span>
                </span>
                {shapeTool === 'rect' && <Check className="w-3.5 h-3.5 text-[#D99B26]" />}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShapeTool('circle');
                  onSelectTool('circle');
                  setContextMenu(null);
                }}
                className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B]"
              >
                <span className="flex items-center gap-2">
                  <Circle className="w-3.5 h-3.5 text-[#9AA4B2]" />
                  Circle
                  <span className="text-[10px] font-mono text-[#6F7A8A]">C</span>
                </span>
                {shapeTool === 'circle' && <Check className="w-3.5 h-3.5 text-[#D99B26]" />}
              </button>
            </>
          ) : contextMenu.kind === 'shiftH' ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShiftDir('left');
                  setContextMenu(null);
                }}
                className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B]"
              >
                <span className="flex items-center gap-2">
                  <MoveLeft className="w-3.5 h-3.5 text-[#9AA4B2]" />
                  Shift left
                </span>
                {shiftDir === 'left' && <Check className="w-3.5 h-3.5 text-[#D99B26]" />}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShiftDir('right');
                  setContextMenu(null);
                }}
                className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B]"
              >
                <span className="flex items-center gap-2">
                  <MoveRight className="w-3.5 h-3.5 text-[#9AA4B2]" />
                  Shift right
                </span>
                {shiftDir === 'right' && <Check className="w-3.5 h-3.5 text-[#D99B26]" />}
              </button>
            </>
          ) : contextMenu.kind === 'shiftV' ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShiftVDir('up');
                  setContextMenu(null);
                }}
                className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B]"
              >
                <span className="flex items-center gap-2">
                  <MoveUp className="w-3.5 h-3.5 text-[#9AA4B2]" />
                  Shift up
                </span>
                {shiftVDir === 'up' && <Check className="w-3.5 h-3.5 text-[#D99B26]" />}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShiftVDir('down');
                  setContextMenu(null);
                }}
                className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B]"
              >
                <span className="flex items-center gap-2">
                  <MoveDown className="w-3.5 h-3.5 text-[#9AA4B2]" />
                  Shift down
                </span>
                {shiftVDir === 'down' && <Check className="w-3.5 h-3.5 text-[#D99B26]" />}
              </button>
            </>
          ) : (
            <button
              type="button"
              role="menuitem"
              disabled={attachedCount === 0}
              onClick={() => {
                onDetachAllPatterns?.();
                setContextMenu(null);
              }}
              className="w-full px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-[#E6EAF0] hover:bg-[#2A303B] disabled:opacity-40 disabled:pointer-events-none"
            >
              <span className="flex items-center gap-2">
                <Unlink className="w-3.5 h-3.5 text-[#F87171]" />
                Detach all
              </span>
              {attachedCount > 0 && (
                <span className="text-[10px] font-mono tabular-nums text-[#8B95A5]">
                  {attachedCount}
                </span>
              )}
            </button>
          )}
        </div>
      )}
    </aside>
  );
};
