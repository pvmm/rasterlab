import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, X } from 'lucide-react';
import {
  MSX2_SPRITE_MAX_PLANES,
  MSX2_SPRITE_PATTERN_LIMIT,
  type EditorLayer,
  type EditorProfile,
  type PalettePreset,
  type ProjectDocument,
  type SpriteFrame,
  type SpritePattern,
} from '../types/editor';
import { getPaletteById, resizePaletteForProfile } from '../data/palettes';
import {
  buildMSXBinary,
  downloadBlob,
  downloadBytes,
  downloadText,
  exportPngBlob,
  generateBasicDataExport,
  generateCHeaderExport,
  generateGplPalette,
  generateZ80AsmExport,
  prepareTopDownExport,
} from '../utils/exporters';
import { serializeProject } from '../utils/storage';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  documentData: ProjectDocument;
  layers: EditorLayer[];
  palette: string[];
  rgb333: [number, number, number][];
  profile: EditorProfile;
  crtAspect: boolean;
  spritePatterns?: SpritePattern[];
  spriteFrames?: SpriteFrame[];
  customPalettes?: PalettePreset[];
  activePalettePresetId?: string;
}

type ExportFormat = 'png' | 'binary' | 'asm' | 'c' | 'basic' | 'gpl' | 'json';

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  documentData,
  layers,
  palette,
  rgb333,
  profile,
  crtAspect,
  spritePatterns,
  spriteFrames,
  customPalettes,
  activePalettePresetId,
}) => {
  const [format, setFormat] = useState<ExportFormat>('binary');
  const [pngScale, setPngScale] = useState(profile.width <= 16 ? 16 : 2);
  const [transparentZero, setTransparentZero] = useState(profile.category === 'sprite');
  const [applyAspect, setApplyAspect] = useState(crtAspect && profile.pixelAspectRatio < 1);
  const [includeBSAVE, setIncludeBSAVE] = useState(true);
  const [includePalette, setIncludePalette] = useState(profile.paletteType === 'v9938_rgb333');
  const [includeBasicDisplay, setIncludeBasicDisplay] = useState(false);
  const [copied, setCopied] = useState(false);

  // Checked pattern IDs when exporting a reduced MSX2 sprite table (> 64 patterns)
  const [checkedPatternIds, setCheckedPatternIds] = useState<string[]>([]);

  // Top-Down -> MSX2 Mode 2 stacked hardware plane limit check (defaults to highest per-sprite maxLayers)
  const [topDownMaxPlanesOverride, setTopDownMaxPlanesOverride] = useState<number | null>(null);
  const [topDownAllowCC, setTopDownAllowCC] = useState<boolean>(true);
  const [topDownOptimizePalette, setTopDownOptimizePalette] = useState<boolean>(true);

  const isSprite = profile.category === 'sprite';
  const isTopDown = profile.constraintMode === 'sprite_topdown';
  const hasPool = isSprite && Boolean(spritePatterns && spritePatterns.length > 0);
  const isOverflow = Boolean(hasPool && spritePatterns!.length > MSX2_SPRITE_PATTERN_LIMIT);
  const isHardwareExport = format === 'binary' || format === 'asm' || format === 'c' || format === 'basic';

  useEffect(() => {
    if (open) {
      setPngScale(profile.width <= 16 ? 16 : 2);
      setTransparentZero(profile.category === 'sprite');
      setApplyAspect(crtAspect && profile.pixelAspectRatio < 1);
      setIncludePalette(profile.paletteType === 'v9938_rgb333');
      setTopDownMaxPlanesOverride(null);
      if (spritePatterns && spritePatterns.length > 0) {
        setCheckedPatternIds(
          spritePatterns.slice(0, MSX2_SPRITE_PATTERN_LIMIT).map((p) => p.id)
        );
      } else {
        setCheckedPatternIds([]);
      }
    }
  }, [open, profile, crtAspect, spritePatterns]);

  // Usage map across animation frames
  const patternUsageMap = useMemo(() => {
    const usage = new Map<string, number>();
    spriteFrames?.forEach((f) => {
      f.layers.forEach((l) => {
        if (!l.patternId) return;
        usage.set(l.patternId, (usage.get(l.patternId) || 0) + 1);
      });
    });
    return usage;
  }, [spriteFrames]);

  const effectiveSelectedIds = useMemo(() => {
    if (!hasPool) return undefined;
    if (!isOverflow) return undefined; // export entire pool when <= 64
    return checkedPatternIds;
  }, [hasPool, isOverflow, checkedPatternIds]);

  const selectedCount = isOverflow ? checkedPatternIds.length : spritePatterns?.length || 0;
  const exportBlockedByLimit =
    isHardwareExport && isOverflow && (selectedCount === 0 || selectedCount > MSX2_SPRITE_PATTERN_LIMIT);

  const highestSpriteMaxLayers = useMemo(() => {
    if (!hasPool || !spritePatterns) return MSX2_SPRITE_MAX_PLANES;
    const pool = effectiveSelectedIds
      ? spritePatterns.filter((p) => effectiveSelectedIds.includes(p.id))
      : spritePatterns;
    if (pool.length === 0) return MSX2_SPRITE_MAX_PLANES;
    return pool.reduce((max, p) => {
      const val =
        typeof p.maxLayers === 'number' && Number.isFinite(p.maxLayers)
          ? Math.max(1, Math.min(MSX2_SPRITE_MAX_PLANES, Math.floor(p.maxLayers)))
          : MSX2_SPRITE_MAX_PLANES;
      return Math.max(max, val);
    }, 1);
  }, [hasPool, spritePatterns, effectiveSelectedIds]);

  const topDownMaxPlanes = topDownMaxPlanesOverride ?? highestSpriteMaxLayers;

  const topDownOptions = useMemo(
    () => ({
      maxPlanes: topDownMaxPlanes,
      usePerSpriteMaxPlanes: topDownMaxPlanesOverride === null,
      allowCC: topDownAllowCC,
      optimizePalette: topDownOptimizePalette,
      customPalettes: customPalettes || [],
      activePalettePresetId,
    }),
    [
      topDownMaxPlanes,
      topDownMaxPlanesOverride,
      topDownAllowCC,
      topDownOptimizePalette,
      customPalettes,
      activePalettePresetId,
    ]
  );

  // Real-time MSX2 Mode 2 hardware check (with per-palette grouping & reordering) for Top-Down sprites
  const topDownCheck = useMemo(() => {
    if (!isTopDown) return null;
    const {
      compiled: results,
      patternPaletteIndices,
      paletteGroups,
      optimization,
      effectiveRgb333,
    } = prepareTopDownExport(
      profile,
      layers,
      rgb333,
      hasPool ? spritePatterns : undefined,
      effectiveSelectedIds,
      topDownOptions,
      palette
    );
    const failed = results
      .map((r, i) => ({ comp: r, palIdx: patternPaletteIndices[i] ?? 0 }))
      .filter((x) => !x.comp.ok);
    const peakPlanes = results.reduce((m, r) => Math.max(m, r.usedPlanes), 0);
    const maxRowColors = results.reduce((m, r) => Math.max(m, r.maxRowColors), 0);
    const totalPlanes = results.reduce((sum, r) => sum + r.usedPlanes, 0);
    const effectivePalette = optimization?.changed ? optimization.palette : palette;
    return {
      results,
      patternPaletteIndices,
      paletteGroups,
      failed,
      ok: failed.length === 0,
      peakPlanes,
      maxRowColors,
      totalPlanes,
      optimization,
      effectivePalette,
      effectiveRgb333,
    };
  }, [
    isTopDown,
    hasPool,
    spritePatterns,
    effectiveSelectedIds,
    layers,
    profile,
    rgb333,
    palette,
    topDownOptions,
  ]);

  const exportBlockedByTopDown = Boolean(isHardwareExport && isTopDown && topDownCheck && !topDownCheck.ok);
  const exportBlocked = exportBlockedByLimit || exportBlockedByTopDown;

  const slug = useMemo(
    () =>
      documentData.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'rasterlab',
    [documentData.name]
  );

  const binaryResult = useMemo(
    () =>
      buildMSXBinary(
        profile,
        layers,
        rgb333,
        includeBSAVE,
        includePalette,
        hasPool ? spritePatterns : undefined,
        effectiveSelectedIds,
        isTopDown ? topDownOptions : undefined
      ),
    [
      profile,
      layers,
      rgb333,
      includeBSAVE,
      includePalette,
      hasPool,
      spritePatterns,
      effectiveSelectedIds,
      isTopDown,
      topDownOptions,
    ]
  );

  const codePreview = useMemo(() => {
    if (format === 'asm') {
      return generateZ80AsmExport(
        profile,
        layers,
        rgb333,
        slug,
        hasPool ? spritePatterns : undefined,
        effectiveSelectedIds,
        isTopDown ? topDownOptions : undefined
      );
    }
    if (format === 'c') {
      return generateCHeaderExport(
        profile,
        layers,
        rgb333,
        slug,
        hasPool ? spritePatterns : undefined,
        effectiveSelectedIds,
        isTopDown ? topDownOptions : undefined
      );
    }
    if (format === 'basic') {
      return generateBasicDataExport(
        profile,
        layers,
        rgb333,
        hasPool ? spritePatterns : undefined,
        effectiveSelectedIds,
        isTopDown ? topDownOptions : undefined,
        isSprite && includeBasicDisplay,
        palette
      );
    }
    if (format === 'gpl') return generateGplPalette(documentData.name, palette);
    if (format === 'json') return JSON.stringify(serializeProject(documentData), null, 2);
    return '';
  }, [
    format,
    profile,
    layers,
    rgb333,
    slug,
    documentData,
    palette,
    hasPool,
    spritePatterns,
    effectiveSelectedIds,
    isTopDown,
    topDownOptions,
    isSprite,
    includeBasicDisplay,
  ]);

  if (!open) return null;

  const togglePatternId = (id: string) => {
    setCheckedPatternIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codePreview);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDownload = async () => {
    if (exportBlocked) return;
    if (format === 'png') {
      const blob = await exportPngBlob(
        profile,
        layers,
        palette,
        pngScale,
        transparentZero,
        applyAspect
      );
      downloadBlob(blob, `${slug}-${profile.width}x${profile.height}-${pngScale}x.png`);
    } else if (format === 'binary') {
      downloadBytes(binaryResult.bytes, `${slug}.${profile.fileExtension}`);
    } else if (format === 'asm') {
      downloadText(codePreview, `${slug}.asm`);
    } else if (format === 'c') {
      downloadText(codePreview, `${slug}.h`);
    } else if (format === 'basic') {
      downloadText(codePreview, `${slug}.bas`);
    } else if (format === 'gpl') {
      downloadText(codePreview, `${slug}.gpl`);
    } else if (format === 'json') {
      downloadText(codePreview, `${slug}.rasterlab.json`, 'application/json');
    }
  };

  const tabs: { id: ExportFormat; label: string }[] = [
    { id: 'binary', label: `MSX .${profile.fileExtension.toUpperCase()}` },
    { id: 'png', label: 'PNG Image' },
    { id: 'asm', label: 'Z80 ASM' },
    { id: 'c', label: 'C Header' },
    { id: 'basic', label: 'BASIC DATA' },
    { id: 'gpl', label: 'Palette .GPL' },
    { id: 'json', label: 'Project JSON' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export artwork"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-[#181B20] border border-[#2A2F38] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2A2F38]">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EAF0]">Export {documentData.name}</h2>
            <p className="text-[11px] text-[#8B95A5] font-mono tabular-nums">
              {profile.name} · {profile.width}×{profile.height} · {profile.maxColors} colors
              {hasPool ? ` · ${spritePatterns!.length} patterns in pool` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="w-7 h-7 rounded flex items-center justify-center text-[#9AA4B2] hover:text-[#E6EAF0] hover:bg-[#232830]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Format tabs */}
        <div className="px-5 pt-3 border-b border-[#2A2F38] flex items-center gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFormat(t.id)}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                format === t.id
                  ? 'border-[#D99B26] text-[#E6EAF0]'
                  : 'border-transparent text-[#8B95A5] hover:text-[#E6EAF0]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto studio-scroll p-5 flex flex-col gap-4">
          {/* Top-Down MSX2 Mode 2 Stacked-Plane Check */}
          {isTopDown && isHardwareExport && topDownCheck && (
            <div
              className={`rounded-md border p-3.5 flex flex-col gap-3 text-xs ${
                topDownCheck.ok
                  ? 'border-[#4ADE80]/40 bg-[#4ADE80]/10'
                  : 'border-[#EF4444]/45 bg-[#EF4444]/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {topDownCheck.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-[#F87171] shrink-0" />
                  )}
                  <span
                    className={`font-semibold ${
                      topDownCheck.ok ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'
                    }`}
                  >
                    {topDownCheck.ok
                      ? `MSX2 Mode 2 check passed (${topDownCheck.results.length} pattern${
                          topDownCheck.results.length === 1 ? '' : 's'
                        } → ${topDownCheck.totalPlanes} plane${topDownCheck.totalPlanes === 1 ? '' : 's'})`
                      : `Exceeds ${topDownMaxPlanes} stacked MSX2 Mode 2 sprite layer${
                          topDownMaxPlanes === 1 ? '' : 's'
                        }`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#9AA4B2]">Layers (max {MSX2_SPRITE_MAX_PLANES}):</span>
                    <div className="flex items-center gap-0.5 bg-[#111317] border border-[#2A2F38] rounded p-0.5">
                      {[1, 2, 3, 4].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setTopDownMaxPlanesOverride(n)}
                          className={`w-6 h-5 rounded font-mono tabular-nums text-[11px] transition-colors ${
                            topDownMaxPlanes === n
                              ? 'bg-[#D99B26] text-[#111317] font-semibold'
                              : 'text-[#9AA4B2] hover:text-[#E6EAF0]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    {topDownMaxPlanesOverride !== null && (
                      <button
                        type="button"
                        onClick={() => setTopDownMaxPlanesOverride(null)}
                        title={`Reset to highest per-sprite limit (${highestSpriteMaxLayers})`}
                        className="text-[10px] text-[#D99B26] hover:underline"
                      >
                        Auto
                      </button>
                    )}
                  </div>
                  <label className="flex items-center gap-1.5 text-[#C6CDD8] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={topDownAllowCC}
                      onChange={(e) => setTopDownAllowCC(e.target.checked)}
                      className="accent-[#D99B26]"
                    />
                    Allow CC (OR)
                  </label>
                  <label
                    className={`flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      topDownAllowCC ? 'text-[#C6CDD8]' : 'text-[#6F7A8A] opacity-60'
                    }`}
                    title="Reorder palette indices 1..15 on export (index 0 stays transparent) to minimize stacked OR layers"
                  >
                    <input
                      type="checkbox"
                      checked={topDownOptimizePalette}
                      disabled={!topDownAllowCC}
                      onChange={(e) => setTopDownOptimizePalette(e.target.checked)}
                      className="accent-[#D99B26]"
                    />
                    Reorder palette
                  </label>
                </div>
              </div>

              {topDownCheck.ok ? (
                <div className="flex flex-col gap-2">
                  <div className="text-[11px] text-[#C6EBD1] font-mono tabular-nums">
                    Peak planes/row: {topDownCheck.peakPlanes} / {topDownMaxPlanes} · Max colors/row: {topDownCheck.maxRowColors} ·{' '}
                    {topDownCheck.paletteGroups.length} palette{topDownCheck.paletteGroups.length === 1 ? '' : 's'}
                    {topDownAllowCC ? ' · CC bit 6 OR stacking enabled' : ' · Direct 1 color per plane per row'}
                  </div>

                  {/* Per-palette-group summary & reorder chips */}
                  <div className="flex flex-col gap-1.5">
                    {topDownCheck.paletteGroups.map((group) => {
                      const opt = group.optimization;
                      return (
                        <div
                          key={`${group.paletteId}-${group.paletteIndex}`}
                          className={`rounded px-2.5 py-2 flex flex-col gap-1.5 text-[10px] font-mono tabular-nums border ${
                            opt?.changed
                              ? 'bg-[#111317]/75 border-[#D99B26]/35'
                              : 'bg-[#111317]/55 border-[#2A2F38]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[#E6EAF0] font-medium">
                              Palette #{group.paletteIndex}: {group.paletteName}
                              <span className="text-[#8B95A5] font-normal">
                                {' '}
                                ({group.patternIds.length} sprite{group.patternIds.length === 1 ? '' : 's'})
                              </span>
                            </span>
                            {opt?.changed ? (
                              <span className="text-[#D99B26] font-medium">
                                Reordered: {opt.beforeTotalPlanes}→{opt.afterTotalPlanes} plane
                                {opt.afterTotalPlanes === 1 ? '' : 's'}
                                {opt.beforePeakPlanes !== opt.afterPeakPlanes
                                  ? ` · peak ${opt.beforePeakPlanes}→${opt.afterPeakPlanes}`
                                  : ''}
                                {opt.beforeRowPlanes !== opt.afterRowPlanes
                                  ? ` · row-planes ${opt.beforeRowPlanes}→${opt.afterRowPlanes}`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-[#8B95A5]">
                                {topDownAllowCC && topDownOptimizePalette
                                  ? 'Order already optimal'
                                  : 'Original order'}
                              </span>
                            )}
                          </div>
                          {opt?.changed && opt.swaps.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[#C6CDD8]">
                              {opt.swaps.map((sw) => (
                                <span
                                  key={`${sw.from}-${sw.to}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#181B20] border border-[#2A2F38]"
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-[1px] border border-white/25"
                                    style={{ backgroundColor: group.originalPalette[sw.from] || '#000' }}
                                  />
                                  <span>
                                    #{sw.from}→#{sw.to}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] text-[#E5B4B4] leading-relaxed">
                    One or more scanlines need more than {topDownMaxPlanes} stacked sprite plane{topDownMaxPlanes === 1 ? '' : 's'}.
                    {!topDownAllowCC
                      ? ' Reduce colors per row or enable Allow CC (OR) to pack and reorder colors via V9938 bit 6.'
                      : ' Reduce colors per row or increase stacked layers (up to 4).'}
                  </p>
                  <div className="max-h-36 overflow-y-auto studio-scroll flex flex-col gap-1 pr-1 font-mono text-[10px]">
                    {topDownCheck.failed.map(({ comp, palIdx }) => {
                      const groupPal = topDownCheck.paletteGroups[palIdx]?.effectivePalette || palette;
                      return (
                        <div
                          key={comp.id}
                          className="rounded bg-[#111317]/80 border border-[#EF4444]/30 px-2.5 py-1.5 flex flex-col gap-1"
                        >
                          <div className="text-[#FCA5A5] font-semibold">
                            {comp.name} (Palette #{palIdx} · max {comp.maxPlanes} layer{comp.maxPlanes === 1 ? '' : 's'}) · {comp.failingRows.length} failing row{comp.failingRows.length === 1 ? '' : 's'}
                          </div>
                          {comp.failingRows.map((row) => (
                            <div key={row.y} className="flex flex-wrap items-center gap-1.5 text-[#E5B4B4]">
                              <span className="text-[#F87171]">Row {row.y.toString().padStart(2, '0')}:</span>
                              <span>
                                {row.uniqueColors.length} colors (needs {row.requiredPlanes} plane{row.requiredPlanes === 1 ? '' : 's'})
                              </span>
                              <span className="flex items-center gap-1">
                                {row.uniqueColors.map((ci) => (
                                  <span
                                    key={ci}
                                    title={`Color #${ci} (${groupPal[ci] || '#000'})`}
                                    className="inline-flex items-center gap-0.5 px-1 rounded bg-[#181B20] border border-[#2A2F38]"
                                  >
                                    <span
                                      className="w-2 h-2 rounded-[1px] border border-white/25"
                                      style={{ backgroundColor: groupPal[ci] || '#000' }}
                                    />
                                    <span>{ci}</span>
                                  </span>
                                ))}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MSX2 >64 Pattern Pool Overflow Warning + Checkable Pattern Selector */}
          {isOverflow && isHardwareExport && spritePatterns && (
            <div className="rounded-md border border-[#EF4444]/45 bg-[#EF4444]/10 p-3.5 flex flex-col gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <div className="font-semibold text-[#FCA5A5]">
                    Pattern pool exceeds MSX2 limit ({spritePatterns.length} / {MSX2_SPRITE_PATTERN_LIMIT} patterns)
                  </div>
                  <p className="text-[#E5B4B4] mt-0.5">
                    MSX2 hardware sprite pattern tables hold at most {MSX2_SPRITE_PATTERN_LIMIT} patterns. Select up to {MSX2_SPRITE_PATTERN_LIMIT} patterns below to export a smaller version (your full project JSON keeps all patterns).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span
                  className={`font-mono tabular-nums font-medium ${
                    selectedCount > MSX2_SPRITE_PATTERN_LIMIT || selectedCount === 0
                      ? 'text-[#F87171]'
                      : 'text-[#4ADE80]'
                  }`}
                >
                  Selected: {selectedCount} / {MSX2_SPRITE_PATTERN_LIMIT}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedPatternIds(
                        spritePatterns.slice(0, MSX2_SPRITE_PATTERN_LIMIT).map((p) => p.id)
                      )
                    }
                    className="px-2 py-1 rounded bg-[#181B20] border border-[#3E4654] text-[#E6EAF0] hover:border-[#D99B26]"
                  >
                    First 64
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedPatternIds(
                        spritePatterns
                          .filter((p) => (patternUsageMap.get(p.id) || 0) > 0)
                          .slice(0, MSX2_SPRITE_PATTERN_LIMIT)
                          .map((p) => p.id)
                      )
                    }
                    className="px-2 py-1 rounded bg-[#181B20] border border-[#3E4654] text-[#E6EAF0] hover:border-[#D99B26]"
                  >
                    Used only
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckedPatternIds([])}
                    className="px-2 py-1 rounded bg-[#181B20] border border-[#3E4654] text-[#9AA4B2] hover:text-[#E6EAF0]"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-1.5 max-h-48 overflow-y-auto studio-scroll pr-1">
                {spritePatterns.map((pat, idx) => {
                  const checked = checkedPatternIds.includes(pat.id);
                  const used = patternUsageMap.get(pat.id) || 0;
                  return (
                    <label
                      key={pat.id}
                      className={`flex items-center gap-1.5 p-1.5 rounded border cursor-pointer text-[10px] transition-colors ${
                        checked
                          ? 'bg-[#20252E] border-[#D99B26]/80 text-[#E6EAF0]'
                          : 'bg-[#111317] border-[#2A2F38] text-[#8B95A5] hover:border-[#3E4654]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePatternId(pat.id)}
                        className="accent-[#D99B26] shrink-0"
                      />
                      <MiniPatCanvas
                        pixels={pat.pixels}
                        width={profile.width}
                        height={profile.height}
                        palette={
                          isTopDown
                            ? (() => {
                                const pid = pat.paletteId || activePalettePresetId || profile.defaultPaletteId;
                                const preset = getPaletteById(pid, customPalettes || []);
                                return resizePaletteForProfile(preset, profile.maxColors, profile.paletteType).colors;
                              })()
                            : undefined
                        }
                      />
                      <div className="min-w-0 leading-tight font-mono tabular-nums">
                        <div className="truncate">#{idx}</div>
                        <div className="text-[9px] text-[#6F7A8A]">
                          {used > 0 ? `${used}×` : 'unused'}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {format === 'binary' && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-center justify-between px-3 py-2.5 rounded bg-[#14171C] border border-[#2A2F38] cursor-pointer">
                  <span>Include 7-byte MSX BSAVE header (0xFE)</span>
                  <input
                    type="checkbox"
                    checked={includeBSAVE}
                    onChange={(e) => setIncludeBSAVE(e.target.checked)}
                    className="accent-[#D99B26]"
                  />
                </label>
                {profile.paletteType === 'v9938_rgb333' && (profile.category !== 'sprite' || isTopDown) && (
                  <label className="flex items-center justify-between px-3 py-2.5 rounded bg-[#14171C] border border-[#2A2F38] cursor-pointer">
                    <span>
                      Append V9938 RGB333 palette{isTopDown && topDownCheck && topDownCheck.paletteGroups.length > 1 ? `s (${topDownCheck.paletteGroups.length} × 32B)` : ' (32B)'}
                      {isTopDown && topDownAllowCC && topDownOptimizePalette ? ' (reordered)' : ''}
                    </span>
                    <input
                      type="checkbox"
                      checked={includePalette}
                      onChange={(e) => setIncludePalette(e.target.checked)}
                      className="accent-[#D99B26]"
                    />
                  </label>
                )}
              </div>

              <div className="p-3.5 rounded bg-[#111317] border border-[#2A2F38] flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#9AA4B2]">Output payload</span>
                  <span className="font-mono text-[#E6EAF0] tabular-nums">
                    {binaryResult.bytes.length.toLocaleString()} bytes
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[#8B95A5]">{binaryResult.summary}</div>
                {(profile.constraintMode === 'sprite_mode2' || isTopDown) && (
                  <div className="text-[11px] text-[#D99B26] pt-1 border-t border-[#2A2F38]">
                    Pattern data is stored in MSX 8×8 quadrant order (TL, BL, TR, BR). Color table rows include bit 6 (0x40) wherever CC OR-combination is enabled.
                  </div>
                )}
                <div className="mt-1 pt-2 border-t border-[#2A2F38] font-mono text-[10px] text-[#6F7A8A] break-all leading-relaxed">
                  {Array.from(binaryResult.bytes.slice(0, 64))
                    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
                    .join(' ')}
                  {binaryResult.bytes.length > 64 ? ' …' : ''}
                </div>
              </div>
            </div>
          )}

          {format === 'png' && (
            <div className="flex flex-col gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[#9AA4B2] mr-2">Nearest-neighbor scale</span>
                {[1, 2, 4, 8, 16].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPngScale(s)}
                    className={`px-3 py-1.5 rounded font-mono tabular-nums border ${
                      pngScale === s
                        ? 'bg-[#D99B26] text-[#111317] border-[#D99B26] font-semibold'
                        : 'bg-[#14171C] text-[#C6CDD8] border-[#2A2F38] hover:border-[#3A4250]'
                    }`}
                  >
                    {s}×
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between px-3 py-2.5 rounded bg-[#14171C] border border-[#2A2F38] cursor-pointer max-w-md">
                <span>Export color index #0 as transparent</span>
                <input
                  type="checkbox"
                  checked={transparentZero}
                  onChange={(e) => setTransparentZero(e.target.checked)}
                  className="accent-[#D99B26]"
                />
              </label>
              {profile.pixelAspectRatio < 1 && (
                <label className="flex items-center justify-between px-3 py-2.5 rounded bg-[#14171C] border border-[#2A2F38] cursor-pointer max-w-md">
                  <span>Apply CRT 2:1 tall pixel aspect</span>
                  <input
                    type="checkbox"
                    checked={applyAspect}
                    onChange={(e) => setApplyAspect(e.target.checked)}
                    className="accent-[#D99B26]"
                  />
                </label>
              )}
              <div className="text-[11px] text-[#8B95A5] font-mono tabular-nums">
                Dimensions: {profile.width * pngScale}×
                {profile.height * pngScale * (applyAspect && profile.pixelAspectRatio < 1 ? 2 : 1)} px
              </div>
            </div>
          )}

          {(format === 'asm' || format === 'c' || format === 'basic' || format === 'gpl' || format === 'json') && (
            <div className="flex flex-col gap-2">
              {format === 'basic' && isSprite && (
                <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded bg-[#14171C] border border-[#2A2F38] text-xs cursor-pointer">
                  <span className="text-[#E6EAF0]">
                    Include MSX-BASIC <span className="font-mono text-[#D99B26]">SCREEN 4</span> display code (press <span className="font-mono">SPACE</span> to cycle sprites)
                  </span>
                  <input
                    type="checkbox"
                    checked={includeBasicDisplay}
                    onChange={(e) => setIncludeBasicDisplay(e.target.checked)}
                    className="accent-[#D99B26] shrink-0"
                  />
                </label>
              )}
              <div className="flex items-center justify-between text-[11px] text-[#8B95A5]">
                <span>Generated preview ({codePreview.split('\n').length} lines)</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2.5 py-1 rounded bg-[#232830] hover:bg-[#2E3540] text-[#E6EAF0] flex items-center gap-1"
                >
                  {copied ? <Check className="w-3 h-3 text-[#4ADE80]" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 rounded bg-[#111317] border border-[#2A2F38] font-mono text-[11px] text-[#C6CDD8] overflow-auto max-h-[300px] studio-scroll leading-relaxed">
                {codePreview}
              </pre>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-[#2A2F38] bg-[#14171C] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#F87171]">
            {exportBlockedByTopDown
              ? `Fix rows exceeding ${topDownMaxPlanes} stacked plane${topDownMaxPlanes === 1 ? '' : 's'} or export PNG/JSON`
              : exportBlockedByLimit
              ? `Select between 1 and ${MSX2_SPRITE_PATTERN_LIMIT} patterns to export`
              : ''}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded text-xs text-[#C6CDD8] hover:text-[#E6EAF0] hover:bg-[#232830]"
            >
              Close
            </button>
            <button
              type="button"
              disabled={exportBlocked}
              onClick={handleDownload}
              className="px-4 py-2 rounded bg-[#D99B26] text-[#111317] text-xs font-semibold hover:bg-[#E8AE3B] disabled:opacity-40 disabled:pointer-events-none flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {isOverflow && isHardwareExport ? `Download (${selectedCount} patterns)` : 'Download File'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const MiniPatCanvas: React.FC<{
  pixels: Uint8Array;
  width: number;
  height: number;
  palette?: string[];
}> = ({ pixels, width, height, palette }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const val = pixels[y * width + x];
        if (val !== 0) {
          ctx.fillStyle = palette ? palette[val & 0x0f] || '#E6EAF0' : '#E6EAF0';
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }, [pixels, width, height, palette]);
  return <canvas ref={ref} className="pixel-canvas w-5 h-5 bg-[#181B20] rounded-[2px] shrink-0" />;
};
