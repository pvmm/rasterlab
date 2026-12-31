import React from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'Drawing Tools',
    items: [
      ['B', 'Pencil'],
      ['E', 'Eraser'],
      ['G', 'Flood fill'],
      ['L', 'Pixel line'],
      ['R', 'Rectangle'],
      ['C', 'Circle / Ellipse'],
      ['I / Alt+Click', 'Color picker'],
      ['M', 'Marquee select'],
      ['V', 'Move / detach patterns'],
    ],
  },
  {
    title: 'Canvas & Color',
    items: [
      ['X', 'Swap primary & secondary colors'],
      ['Scroll wheel', 'Zoom canvas'],
      ['Space + Drag', 'Pan canvas'],
      ['#', 'Toggle pixel grid'],
      ['Ctrl/Cmd + Z', 'Undo'],
      ['Ctrl/Cmd + Shift + Z', 'Redo'],
      ['Ctrl/Cmd + C', 'Copy selection'],
      ['Ctrl/Cmd + X', 'Cut selection'],
      ['Ctrl/Cmd + V', 'Paste selection'],
      ['Right-click', 'Paint secondary color'],
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#181B20] border border-[#2A2F38] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2A2F38]">
          <h2 className="text-sm font-semibold text-[#E6EAF0]">Keyboard Shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="w-7 h-7 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-6">
          {GROUPS.map((g) => (
            <div key={g.title} className="flex flex-col gap-2">
              <h3 className="text-xs font-medium text-[#D99B26]">{g.title}</h3>
              <div className="flex flex-col gap-1.5 text-xs">
                {g.items.map(([k, desc]) => (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <span className="text-[#9AA4B2]">{desc}</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#111317] border border-[#2A2F38] font-mono text-[10px] text-[#E6EAF0] whitespace-nowrap">
                      {k}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
