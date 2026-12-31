import React, { useState } from 'react';
import { FilePlus2, FolderOpen, Plus, Trash2, X } from 'lucide-react';
import type {
  ConstraintMode,
  EditorProfile,
  PaletteType,
  SerializedProject,
} from '../types/editor';
import { BUILT_IN_PROFILES } from '../data/profiles';

interface ProfilesModalProps {
  open: boolean;
  initialTab: 'profiles' | 'custom' | 'projects';
  activeProfileId: string;
  customProfiles: EditorProfile[];
  savedProjects: SerializedProject[];
  onClose: () => void;
  onLoadProfile: (profile: EditorProfile, withSample: boolean) => void;
  onCreateCustomProfile: (profile: EditorProfile) => void;
  onDeleteCustomProfile: (id: string) => void;
  onLoadProject: (project: SerializedProject) => void;
  onDeleteProject: (id: string) => void;
  onSaveCurrentProject: (name: string) => void;
  onNewProject: () => void;
  currentProjectName: string;
}

export const ProfilesModal: React.FC<ProfilesModalProps> = ({
  open,
  initialTab,
  activeProfileId,
  customProfiles,
  savedProjects,
  onClose,
  onLoadProfile,
  onCreateCustomProfile,
  onDeleteCustomProfile,
  onLoadProject,
  onDeleteProject,
  onSaveCurrentProject,
  onNewProject,
  currentProjectName,
}) => {
  const [tab, setTab] = useState<'profiles' | 'custom' | 'projects'>(initialTab);
  const [catFilter, setCatFilter] = useState<'all' | 'sprite' | 'tilemap' | 'bitmap'>('all');
  const [withSample, setWithSample] = useState(false);

  // Custom profile form state
  const [cpName, setCpName] = useState('Custom Retro 64×64');
  const [cpWidth, setCpWidth] = useState(64);
  const [cpHeight, setCpHeight] = useState(64);
  const [cpColors, setCpColors] = useState<4 | 16 | 256>(16);
  const [cpMode, setCpMode] = useState<ConstraintMode>('bitmap');
  const [cpPalType, setCpPalType] = useState<PaletteType>('v9938_rgb333');
  const [cpAspect, setCpAspect] = useState<number>(1);
  const [projName, setProjName] = useState(currentProjectName);

  React.useEffect(() => {
    if (open) {
      setTab(initialTab);
      setProjName(currentProjectName);
    }
  }, [open, initialTab, currentProjectName]);

  if (!open) return null;

  const allProfiles = [...BUILT_IN_PROFILES, ...customProfiles];
  const filtered =
    catFilter === 'all' ? allProfiles : allProfiles.filter((p) => p.category === catFilter);

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(8, Math.min(512, Math.round(cpWidth)));
    const h = Math.max(8, Math.min(424, Math.round(cpHeight)));
    const category =
      cpMode === 'sprite_mode1' || cpMode === 'sprite_mode2' || cpMode === 'sprite_topdown'
        ? 'sprite'
        : cpMode === 'tilemap_8x1'
        ? 'tilemap'
        : 'bitmap';
    const effectivePal: PaletteType = cpColors === 256 ? 'msx2_rgb332' : cpPalType;
    const profile: EditorProfile = {
      id: `custom-${Date.now()}`,
      name: cpName.trim() || `Custom ${w}×${h}`,
      shortName: `${w}×${h}`,
      description: `Custom ${category} profile (${w}×${h}, ${cpColors} colors).`,
      category,
      hardware: 'Custom',
      width: w,
      height: h,
      maxColors: cpColors,
      paletteType: effectivePal,
      constraintMode: cpMode,
      pixelAspectRatio: cpAspect,
      fileExtension: category === 'sprite' ? 'spr' : 'bin',
      vramNote: `${w}×${h} custom layout`,
      isBuiltIn: false,
      defaultPaletteId:
        effectivePal === 'msx2_rgb332'
          ? 'msx2-screen8-grb332'
          : effectivePal === 'msx1_fixed'
          ? 'tms9918a'
          : cpColors === 4
          ? 'screen6-4'
          : 'v9938-default',
    };
    onCreateCustomProfile(profile);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Profiles and projects"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] bg-[#181B20] border border-[#2A2F38] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2A2F38]">
          <div className="flex items-center gap-6">
            <h2 className="text-sm font-semibold text-[#E6EAF0]">Projects & Profiles</h2>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#111317] border border-[#2A2F38]">
              {[
                { id: 'projects', label: `Saved Projects (${savedProjects.length})` },
                { id: 'profiles', label: 'Hardware Profiles' },
                { id: 'custom', label: 'Create Profile' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as typeof tab)}
                  className={`px-3 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    tab === t.id
                      ? 'bg-[#232830] text-[#E6EAF0]'
                      : 'text-[#8B95A5] hover:text-[#E6EAF0]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-7 h-7 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-5">
          {tab === 'profiles' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-0.5 bg-[#111317] rounded-md border border-[#2A2F38]">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'sprite', label: 'Sprites' },
                    { id: 'tilemap', label: 'Tile Maps' },
                    { id: 'bitmap', label: 'Bitmaps' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setCatFilter(f.id as typeof catFilter)}
                      className={`px-3 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                        catFilter === f.id
                          ? 'bg-[#232830] text-[#E6EAF0] font-medium'
                          : 'text-[#8B95A5] hover:text-[#E6EAF0]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-xs text-[#C6CDD8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={withSample}
                    onChange={(e) => setWithSample(e.target.checked)}
                    className="accent-[#D99B26]"
                  />
                  Load starter sample artwork
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filtered.map((profile) => {
                  const isActive = profile.id === activeProfileId;
                  return (
                    <div
                      key={profile.id}
                      className={`rounded-md p-3.5 border transition-colors flex flex-col gap-2 ${
                        isActive
                          ? 'bg-[#20252E] border-[#D99B26]/80'
                          : 'bg-[#14171C] border-[#2A2F38] hover:border-[#3D4655]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-medium text-[#E6EAF0]">{profile.name}</div>
                          <div className="text-[11px] text-[#8B95A5] font-mono tabular-nums mt-0.5">
                            {profile.hardware} · {profile.width}×{profile.height} · {profile.maxColors} colors
                          </div>
                        </div>
                        {!profile.isBuiltIn && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomProfile(profile.id)}
                            title="Delete custom profile"
                            className="text-[#6F7A8A] hover:text-[#F87171] p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <p className="text-xs text-[#9AA4B2] leading-relaxed flex-1">
                        {profile.description}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2A2F38]">
                        <span className="text-[10px] font-mono text-[#6F7A8A] truncate">
                          {profile.vramNote}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onLoadProfile(profile, withSample);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded text-xs font-medium bg-[#D99B26] text-[#111317] hover:bg-[#E8AE3B] transition-colors whitespace-nowrap shrink-0"
                        >
                          {isActive ? 'Reload' : 'Load'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'custom' && (
            <form onSubmit={handleCreateCustom} className="max-w-lg flex flex-col gap-4">
              <p className="text-xs text-[#9AA4B2] leading-relaxed">
                Define a reusable custom resolution profile with your preferred color limit, palette format, and hardware constraint rule. Saved automatically in your browser.
              </p>

              <label className="flex flex-col gap-1.5 text-xs">
                <span className="text-[#C6CDD8]">Profile name</span>
                <input
                  type="text"
                  value={cpName}
                  onChange={(e) => setCpName(e.target.value)}
                  className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0]"
                  required
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="text-[#C6CDD8]">Width (px)</span>
                  <input
                    type="number"
                    min={8}
                    max={512}
                    value={cpWidth}
                    onChange={(e) => setCpWidth(Number(e.target.value))}
                    className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0] font-mono tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="text-[#C6CDD8]">Height (px)</span>
                  <input
                    type="number"
                    min={8}
                    max={424}
                    value={cpHeight}
                    onChange={(e) => setCpHeight(Number(e.target.value))}
                    className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0] font-mono tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="text-[#C6CDD8]">Color depth</span>
                  <select
                    value={cpColors}
                    onChange={(e) => setCpColors(Number(e.target.value) as 4 | 16 | 256)}
                    className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0]"
                  >
                    <option value={4}>4 colors (2 bpp)</option>
                    <option value={16}>16 colors (4 bpp)</option>
                    <option value={256}>256 colors (8 bpp / GRB332)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="text-[#C6CDD8]">Hardware mode</span>
                  <select
                    value={cpMode}
                    onChange={(e) => setCpMode(e.target.value as ConstraintMode)}
                    className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0]"
                  >
                    <option value="bitmap">Bitmap (free per pixel)</option>
                    <option value="tilemap_8x1">Tile Map (2 colors / 8×1 row)</option>
                    <option value="sprite_mode1">Sprite Mode 1 (1 color / plane)</option>
                    <option value="sprite_mode2">Sprite Mode 2 (per-row + CC OR)</option>
                    <option value="sprite_topdown">Sprite Top-Down (16 colors, check on export)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="text-[#C6CDD8]">Palette format</span>
                  <select
                    value={cpColors === 256 ? 'msx2_rgb332' : cpPalType}
                    disabled={cpColors === 256}
                    onChange={(e) => setCpPalType(e.target.value as PaletteType)}
                    className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0] disabled:opacity-50"
                  >
                    <option value="v9938_rgb333">V9938 RGB333 (0–7/channel)</option>
                    <option value="msx1_fixed">MSX1 TMS9918A Fixed</option>
                    <option value="custom_rgb888">Custom 24-bit RGB</option>
                    {cpColors === 256 && <option value="msx2_rgb332">V9938 GRB332 (256 colors)</option>}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="text-[#C6CDD8]">Pixel aspect ratio</span>
                  <select
                    value={cpAspect}
                    onChange={(e) => setCpAspect(Number(e.target.value))}
                    className="h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-[#E6EAF0]"
                  >
                    <option value={1}>1:1 Square pixels</option>
                    <option value={0.5}>1:2 Tall pixels (MSX 512-col CRT)</option>
                  </select>
                </label>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-[#D99B26] text-[#111317] text-xs font-semibold hover:bg-[#E8AE3B] flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save & Load Profile
                </button>
              </div>
            </form>
          )}

          {tab === 'projects' && (
            <div className="flex flex-col gap-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveCurrentProject(projName.trim() || currentProjectName);
                }}
                className="flex items-center gap-2 pb-4 border-b border-[#2A2F38]"
              >
                <button
                  type="button"
                  onClick={() => {
                    onNewProject();
                    onClose();
                  }}
                  title="Start a blank project from zero using the current profile"
                  className="h-9 px-3 rounded bg-[#232830] border border-[#3A4250] hover:border-[#D99B26]/70 text-[#E6EAF0] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[#D99B26]" />
                  New
                </button>
                <input
                  type="text"
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="Project title"
                  className="flex-1 h-9 px-3 rounded bg-[#111317] border border-[#2A2F38] text-xs text-[#E6EAF0]"
                />
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-[#D99B26] text-[#111317] text-xs font-semibold hover:bg-[#E8AE3B] whitespace-nowrap shrink-0"
                >
                  Save Current
                </button>
              </form>

              {savedProjects.length === 0 ? (
                <div className="text-center py-10 text-xs text-[#6F7A8A]">
                  No saved projects yet. Save your active sprite or screen above to keep it in this browser.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {savedProjects.map((proj) => (
                    <div
                      key={proj.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded bg-[#14171C] border border-[#2A2F38] hover:border-[#3A4250]"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#E6EAF0] truncate">
                          {proj.name}
                        </div>
                        <div className="text-[11px] text-[#6F7A8A] font-mono tabular-nums">
                          {proj.profile.shortName} · {proj.profile.width}×{proj.profile.height} ·{' '}
                          {proj.layers.length} layer{proj.layers.length === 1 ? '' : 's'} ·{' '}
                          {new Date(proj.updatedAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadProject(proj);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded bg-[#232830] hover:bg-[#2E3540] text-[#E6EAF0] text-xs font-medium flex items-center gap-1.5"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProject(proj.id)}
                          aria-label={`Delete ${proj.name}`}
                          className="p-1.5 text-[#6F7A8A] hover:text-[#F87171]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
