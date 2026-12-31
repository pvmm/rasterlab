import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MSX2_SPRITE_MAX_PLANES,
  type EditorLayer,
  type EditorProfile,
  type HistorySnapshot,
  type PalettePreset,
  type PatternPixelEdit,
  type PixelClipboard,
  type ProjectDocument,
  type SelectionRect,
  type SerializedProject,
  type SpriteFrame,
  type SpritePattern,
  type TileStamp,
  type ToolId,
} from './types/editor';
import { BUILT_IN_PROFILES, getProfileById } from './data/profiles';
import {
  BUILT_IN_PALETTES,
  getPaletteById,
  getPalettePresetNumber,
  hexToRgb333,
  resizePaletteForProfile,
  rgb333ToHex,
} from './data/palettes';
import {
  buildInitialSpritePoolAndFrames,
  buildSampleLayers,
  type SampleProjectEntry,
} from './data/samples';
import {
  cloneLayer,
  compositeLayers,
  createEmptyLayer,
  detectTileRowClashes,
  flipBufferHorizontal,
  flipBufferVertical,
  shiftBuffer,
} from './utils/pixelEngine';
import {
  deleteProjectFromStorage,
  deserializeProject,
  loadCustomPalettes,
  loadCustomProfiles,
  loadSavedProjects,
  saveCustomPalettes,
  saveCustomProfiles,
  saveProjectToStorage,
} from './utils/storage';
import { ToolRail } from './components/ToolRail';
import { CanvasViewport } from './components/CanvasViewport';
import { PalettePanel } from './components/PalettePanel';
import { LayersPanel } from './components/LayersPanel';
import { TilemapPanel } from './components/TilemapPanel';
import { ProfilesModal, type ProfilesModalTab } from './components/ProfilesModal';
import { ExportModal } from './components/ExportModal';
import { ImportModal } from './components/ImportModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SpritePoolDock } from './components/SpritePoolDock';

function clonePatterns(patterns: SpritePattern[]): SpritePattern[] {
  return patterns.map((p) => ({
    ...p,
    pixels: new Uint8Array(p.pixels),
    rowColors: [...p.rowColors],
    rowCC: [...p.rowCC],
  }));
}

function cloneFrames(frames: SpriteFrame[]): SpriteFrame[] {
  return frames.map((f) => ({ ...f, layers: f.layers.map(cloneLayer) }));
}

function hydrateLayersWithPatterns(
  layers: EditorLayer[],
  patterns: SpritePattern[]
): EditorLayer[] {
  if (patterns.length === 0) return layers;
  const map = new Map(patterns.map((p) => [p.id, p]));
  return layers.map((l) => {
    const pat = l.patternId ? map.get(l.patternId) : undefined;
    if (!pat) return l;
    return {
      ...l,
      pixels: new Uint8Array(pat.pixels),
      spriteColor: pat.spriteColor,
      rowColors: [...pat.rowColors],
      rowCC: [...pat.rowCC],
    };
  });
}

function makeInitialState() {
  const initialProfile = BUILT_IN_PROFILES[0]; // MSX2 Sprite 16x16 (Top-Down) default editor
  const palPreset = getPaletteById(initialProfile.defaultPaletteId);
  const { colors, rgb333 } = resizePaletteForProfile(
    palPreset,
    initialProfile.maxColors,
    initialProfile.paletteType
  );
  const { patterns, frames } = buildInitialSpritePoolAndFrames(initialProfile, false);
  const layers = hydrateLayersWithPatterns(frames[0].layers, patterns);
  return {
    id: `proj-${Date.now()}`,
    name: 'Untitled',
    profile: initialProfile,
    palette: colors,
    rgb333,
    layers,
    activeLayerId: layers[1]?.id || layers[0].id,
    spritePatterns: patterns,
    spriteFrames: frames,
    activeFrameId: frames[0].id,
  };
}

export default function App() {
  const init = useMemo(() => makeInitialState(), []);

  const [projectId, setProjectId] = useState(init.id);
  const [projectName, setProjectName] = useState(init.name);
  const [profile, setProfile] = useState<EditorProfile>(init.profile);
  const [palette, setPalette] = useState<string[]>(init.palette);
  const [rgb333, setRgb333] = useState<[number, number, number][]>(init.rgb333);
  const [layers, setLayers] = useState<EditorLayer[]>(init.layers);
  const [activeLayerId, setActiveLayerId] = useState<string>(init.activeLayerId);
  const [isolateLayerId, setIsolateLayerId] = useState<string | null>(null);

  // Shared Sprite Pattern Pool & Animation Frames (used when profile.category === 'sprite')
  const [spritePatterns, setSpritePatterns] = useState<SpritePattern[]>(init.spritePatterns);
  const [spriteFrames, setSpriteFrames] = useState<SpriteFrame[]>(init.spriteFrames);
  const [activeFrameId, setActiveFrameId] = useState<string>(init.activeFrameId);
  const [isPlaying, setIsPlaying] = useState(false);
  const [cycleLoop, setCycleLoop] = useState(true);
  const [animFps, setAnimFps] = useState(4);
  const [attachedPatterns, setAttachedPatterns] = useState<Record<string, string>>({});
  const [draggingPoolPatternId, setDraggingPoolPatternId] = useState<string | null>(null);

  // Saved user data (localStorage)
  const [customPalettes, setCustomPalettes] = useState<PalettePreset[]>(() => loadCustomPalettes());
  const [activePalettePresetId, setActivePalettePresetId] = useState<string>(
    init.profile.defaultPaletteId
  );
  const [customProfiles, setCustomProfiles] = useState<EditorProfile[]>(() => loadCustomProfiles());
  const [savedProjects, setSavedProjects] = useState<SerializedProject[]>(() => loadSavedProjects());

  // Tool & UI state
  const [activeTool, setActiveTool] = useState<ToolId>('pencil');
  const [primaryColor, setPrimaryColor] = useState(4); // Crimson default for fun OR layering
  const [secondaryColor, setSecondaryColor] = useState(2); // Cobalt
  const [brushSize, setBrushSize] = useState(1);
  const [shapeFilled, setShapeFilled] = useState(false);
  const [showPixelGrid, setShowPixelGrid] = useState(true);
  const [showTileGrid, setShowTileGrid] = useState(true);
  const [showClashOverlay, setShowClashOverlay] = useState(true);
  const [strictTileMode, setStrictTileMode] = useState(true);
  const [crtAspect, setCrtAspect] = useState(false);
  const [selection, setSelection] = useState<SelectionRect | null>(null);
  const [clipboard, setClipboard] = useState<PixelClipboard | null>(null);
  const [activeTile, setActiveTile] = useState({ tx: 0, ty: 0 });
  const [stamps, setStamps] = useState<TileStamp[]>([]);
  const [activeStampId, setActiveStampId] = useState<string | null>(null);
  const [hoverRow, setHoverRow] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Right sidebar tab on compact view
  const [inspectorTab, setInspectorTab] = useState<'all' | 'palette' | 'layers'>('all');

  // Modals
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [profilesInitialTab, setProfilesInitialTab] = useState<ProfilesModalTab>('profiles');
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Unsaved changes tracking (false on blank start, after save, or right after load)
  const [isDirty, setIsDirty] = useState(false);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const pushHistory = useCallback(() => {
    const snap: HistorySnapshot = {
      layers: layers.map(cloneLayer),
      palette: [...palette],
      rgb333: rgb333.map((c) => [c[0], c[1], c[2]]),
      activePalettePresetId,
      activeLayerId,
      spritePatterns: clonePatterns(spritePatterns),
      spriteFrames: cloneFrames(spriteFrames),
      activeFrameId,
      attachedPatterns: { ...attachedPatterns },
    };
    setUndoStack((prev) => [...prev.slice(-49), snap]);
    setRedoStack([]);
    setIsDirty(true);
  }, [layers, palette, rgb333, activePalettePresetId, activeLayerId, spritePatterns, spriteFrames, activeFrameId, attachedPatterns]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const currentSnap: HistorySnapshot = {
        layers: layers.map(cloneLayer),
        palette: [...palette],
        rgb333: rgb333.map((c) => [c[0], c[1], c[2]]),
        activePalettePresetId,
        activeLayerId,
        spritePatterns: clonePatterns(spritePatterns),
        spriteFrames: cloneFrames(spriteFrames),
        activeFrameId,
        attachedPatterns: { ...attachedPatterns },
      };
      setRedoStack((r) => [...r.slice(-49), currentSnap]);
      setLayers(last.layers.map(cloneLayer));
      setPalette(last.palette);
      setRgb333(last.rgb333);
      if (last.activePalettePresetId) setActivePalettePresetId(last.activePalettePresetId);
      setActiveLayerId(last.activeLayerId);
      if (last.spritePatterns) setSpritePatterns(clonePatterns(last.spritePatterns));
      if (last.spriteFrames) setSpriteFrames(cloneFrames(last.spriteFrames));
      if (last.activeFrameId) setActiveFrameId(last.activeFrameId);
      if (last.attachedPatterns) setAttachedPatterns({ ...last.attachedPatterns });
      return prev.slice(0, -1);
    });
  }, [layers, palette, rgb333, activePalettePresetId, activeLayerId, spritePatterns, spriteFrames, activeFrameId, attachedPatterns]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      const currentSnap: HistorySnapshot = {
        layers: layers.map(cloneLayer),
        palette: [...palette],
        rgb333: rgb333.map((c) => [c[0], c[1], c[2]]),
        activePalettePresetId,
        activeLayerId,
        spritePatterns: clonePatterns(spritePatterns),
        spriteFrames: cloneFrames(spriteFrames),
        activeFrameId,
        attachedPatterns: { ...attachedPatterns },
      };
      setUndoStack((u) => [...u.slice(-49), currentSnap]);
      setLayers(next.layers.map(cloneLayer));
      setPalette(next.palette);
      setRgb333(next.rgb333);
      if (next.activePalettePresetId) setActivePalettePresetId(next.activePalettePresetId);
      setActiveLayerId(next.activeLayerId);
      if (next.spritePatterns) setSpritePatterns(clonePatterns(next.spritePatterns));
      if (next.spriteFrames) setSpriteFrames(cloneFrames(next.spriteFrames));
      if (next.activeFrameId) setActiveFrameId(next.activeFrameId);
      if (next.attachedPatterns) setAttachedPatterns({ ...next.attachedPatterns });
      return prev.slice(0, -1);
    });
  }, [layers, palette, rgb333, activePalettePresetId, activeLayerId, spritePatterns, spriteFrames, activeFrameId, attachedPatterns]);

  // Keep active frame layers synchronized into spriteFrames whenever layers change in sprite mode
  useEffect(() => {
    if (profile.category !== 'sprite') return;
    setSpriteFrames((prev) =>
      prev.map((f) => (f.id === activeFrameId ? { ...f, layers } : f))
    );
  }, [layers, activeFrameId, profile.category]);

  // Animation playback timer (with Cycle loop option)
  useEffect(() => {
    if (!isPlaying || profile.category !== 'sprite' || spriteFrames.length < 2) return;
    const interval = window.setInterval(() => {
      const idx = spriteFrames.findIndex((f) => f.id === activeFrameId);
      const nextIdx = idx + 1;
      if (nextIdx >= spriteFrames.length) {
        if (cycleLoop) {
          const first = spriteFrames[0];
          setActiveFrameId(first.id);
          setLayers(hydrateLayersWithPatterns(first.layers, spritePatterns));
          setActiveLayerId((prevId) =>
            first.layers.some((l) => l.id === prevId) ? prevId : first.layers[first.layers.length - 1]?.id || ''
          );
        } else {
          setIsPlaying(false);
        }
      } else {
        const nextFrame = spriteFrames[nextIdx];
        setActiveFrameId(nextFrame.id);
        setLayers(hydrateLayersWithPatterns(nextFrame.layers, spritePatterns));
        setActiveLayerId((prevId) =>
          nextFrame.layers.some((l) => l.id === prevId)
            ? prevId
            : nextFrame.layers[nextFrame.layers.length - 1]?.id || ''
        );
      }
    }, Math.max(50, Math.round(1000 / animFps)));
    return () => window.clearInterval(interval);
  }, [isPlaying, cycleLoop, animFps, activeFrameId, spriteFrames, spritePatterns, profile.category]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.metaKey || e.ctrlKey) return;

      switch (e.key.toLowerCase()) {
        case 'b':
          setActiveTool('pencil');
          break;
        case 'e':
          setActiveTool('eraser');
          break;
        case 'g':
          setActiveTool('fill');
          break;
        case 'l':
          setActiveTool('line');
          break;
        case 'r':
          setActiveTool('rect');
          break;
        case 'c':
          setActiveTool('circle');
          break;
        case 'i':
          setActiveTool('eyedropper');
          break;
        case 'm':
          setActiveTool('select');
          break;
        case 'v':
          if (
            (profile.constraintMode === 'sprite_mode2' || profile.constraintMode === 'sprite_topdown') &&
            profile.width === 16 &&
            profile.height === 16
          ) {
            setActiveTool('move-pattern');
          }
          break;
        case 'x':
          setPrimaryColor(secondaryColor);
          setSecondaryColor(primaryColor);
          break;
        case '#':
          setShowPixelGrid((v) => !v);
          break;
        case 'escape':
          if (e.defaultPrevented) break;
          setSelection(null);
          setActiveStampId(null);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, primaryColor, secondaryColor, profile.constraintMode, profile.width, profile.height]);

  // Derived composed image & tilemap clash list
  const composed = useMemo(
    () => compositeLayers(layers, profile.width, profile.height, profile.constraintMode),
    [layers, profile.width, profile.height, profile.constraintMode]
  );

  const clashes = useMemo(() => {
    if (profile.constraintMode !== 'tilemap_8x1') return [];
    return detectTileRowClashes(composed, profile.width, profile.height);
  }, [composed, profile.constraintMode, profile.width, profile.height]);

  const activeStampPixels = useMemo(
    () => stamps.find((s) => s.id === activeStampId)?.pixels || null,
    [stamps, activeStampId]
  );

  // Layer pixel updater (mutates cloned active layer cleanly AND syncs shared SpritePattern pool)
  const updateActiveLayerPixels = useCallback(
    (updater: (pixels: Uint8Array, layer: EditorLayer) => void) => {
      const targetLayer = layers.find((l) => l.id === activeLayerId);
      if (!targetLayer) return;
      const updatedLayer = cloneLayer(targetLayer);
      updater(updatedLayer.pixels, updatedLayer);

      if (profile.category === 'sprite' && updatedLayer.patternId) {
        const patId = updatedLayer.patternId;
        const newPixels = new Uint8Array(updatedLayer.pixels);
        const newSpriteColor = updatedLayer.spriteColor;
        const newRowColors = [...updatedLayer.rowColors];
        const newRowCC = [...updatedLayer.rowCC];
        setSpritePatterns((prev) =>
          prev.map((p) =>
            p.id === patId
              ? {
                  ...p,
                  pixels: newPixels,
                  spriteColor: newSpriteColor,
                  rowColors: [...newRowColors],
                  rowCC: [...newRowCC],
                }
              : p
          )
        );
        // Update every layer in active frame sharing this patternId so canvas reflects shared edits instantly
        setLayers((prev) =>
          prev.map((layer) => {
            if (layer.id === activeLayerId) return updatedLayer;
            if (layer.patternId === patId) {
              return {
                ...layer,
                pixels: new Uint8Array(newPixels),
                spriteColor: newSpriteColor,
                rowColors: [...newRowColors],
                rowCC: [...newRowCC],
              };
            }
            return layer;
          })
        );
        // Also keep inactive frames hydrated with the edited pattern pixels and colors
        setSpriteFrames((prev) =>
          prev.map((frame) => ({
            ...frame,
            layers: frame.layers.map((l) =>
              l.id === activeLayerId
                ? updatedLayer
                : l.patternId === patId
                ? {
                    ...l,
                    pixels: new Uint8Array(newPixels),
                    spriteColor: newSpriteColor,
                    rowColors: [...newRowColors],
                    rowCC: [...newRowCC],
                  }
                : l
            ),
          }))
        );
      } else {
        setLayers((prev) =>
          prev.map((layer) => (layer.id === activeLayerId ? updatedLayer : layer))
        );
      }
    },
    [activeLayerId, layers, profile.category]
  );

  // Profile loading
  const loadProfile = useCallback(
    (
      nextProfile: EditorProfile,
      withSample: boolean,
      customName?: string,
      sampleId?: string,
      samplePaletteId?: string
    ) => {
      setIsPlaying(false);
      const preset = getPaletteById(samplePaletteId || nextProfile.defaultPaletteId, customPalettes);
      const { colors, rgb333: nextRgb333 } = resizePaletteForProfile(
        preset,
        nextProfile.maxColors,
        nextProfile.paletteType
      );

      let nextLayers: EditorLayer[];
      if (nextProfile.category === 'sprite') {
        const { patterns, frames } = buildInitialSpritePoolAndFrames(nextProfile, withSample, sampleId);
        setSpritePatterns(patterns);
        setSpriteFrames(frames);
        setActiveFrameId(frames[0].id);
        nextLayers = hydrateLayersWithPatterns(frames[0].layers, patterns);
      } else {
        setSpritePatterns([]);
        setSpriteFrames([]);
        setActiveFrameId('');
        nextLayers = withSample
          ? buildSampleLayers(nextProfile)
          : [
              createEmptyLayer(
                `layer-${Date.now()}`,
                'Layer 1',
                nextProfile.width,
                nextProfile.height,
                Math.min(15, nextProfile.maxColors - 1),
                false
              ),
            ];
      }

      setProjectId(`proj-${Date.now()}`);
      setProjectName(
        customName || (withSample ? `${nextProfile.shortName} Sample` : `${nextProfile.shortName} Draft`)
      );
      setProfile(nextProfile);
      setPalette(colors);
      setRgb333(nextRgb333);
      setActivePalettePresetId(preset.id);
      setLayers(nextLayers);
      setActiveLayerId(nextLayers[nextLayers.length - 1].id);
      setIsolateLayerId(null);
      setSelection(null);
      setStamps([]);
      setActiveStampId(null);
      setAttachedPatterns({});
      setDraggingPoolPatternId(null);
      setActiveTool((prev) =>
        prev === 'move-pattern' &&
        !(
          (nextProfile.constraintMode === 'sprite_mode2' || nextProfile.constraintMode === 'sprite_topdown') &&
          nextProfile.width === 16 &&
          nextProfile.height === 16
        )
          ? 'pencil'
          : prev
      );
      setUndoStack([]);
      setRedoStack([]);
      setIsDirty(false);
      setActiveTile({ tx: 0, ty: 0 });
      setCrtAspect(nextProfile.pixelAspectRatio < 1);
      setShowPixelGrid(nextProfile.width <= 64);
      setShowTileGrid(nextProfile.constraintMode === 'tilemap_8x1' || nextProfile.category === 'sprite');
      if (nextProfile.constraintMode === 'sprite_topdown') {
        setInspectorTab('all');
      }
      setPrimaryColor(nextProfile.maxColors === 256 ? 227 : Math.min(nextProfile.maxColors - 1, 4));
      setSecondaryColor(nextProfile.maxColors === 256 ? 19 : Math.min(nextProfile.maxColors - 1, 2));
      showToast(
        withSample && customName
          ? `Loaded sample: ${customName}`
          : `Loaded profile: ${nextProfile.name}`
      );
    },
    [customPalettes, showToast]
  );

  const handleLoadSample = useCallback(
    (sample: SampleProjectEntry) => {
      const targetProfile = getProfileById(sample.profileId, customProfiles);
      loadProfile(targetProfile, true, sample.name, sample.id, sample.paletteId);
    },
    [customProfiles, loadProfile]
  );

  // Top-Down per-sprite palette helpers
  const assignPaletteToActiveTopDownPattern = useCallback(
    (presetId: string) => {
      if (profile.constraintMode !== 'sprite_topdown') return;
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      if (!activeLayer?.patternId) return;
      setSpritePatterns((prev) =>
        prev.map((p) => (p.id === activeLayer.patternId ? { ...p, paletteId: presetId } : p))
      );
    },
    [profile.constraintMode, layers, activeLayerId]
  );

  const switchPaletteForPattern = useCallback(
    (pat?: SpritePattern) => {
      if (profile.constraintMode !== 'sprite_topdown' || !pat) return;
      const targetPalId = pat.paletteId || profile.defaultPaletteId;
      if (targetPalId === activePalettePresetId) return;
      const preset = getPaletteById(targetPalId, customPalettes);
      const { colors, rgb333: nextRgb } = resizePaletteForProfile(
        preset,
        profile.maxColors,
        profile.paletteType
      );
      setPalette(colors);
      setRgb333(nextRgb);
      setActivePalettePresetId(preset.id);
    },
    [profile.constraintMode, profile.defaultPaletteId, profile.maxColors, profile.paletteType, activePalettePresetId, customPalettes]
  );

  const getPatternPalette = useCallback(
    (pat: SpritePattern) => {
      const targetPalId = pat.paletteId || activePalettePresetId || profile.defaultPaletteId;
      const preset = getPaletteById(targetPalId, customPalettes);
      const number = getPalettePresetNumber(preset.id, customPalettes);
      if (targetPalId === activePalettePresetId) {
        return { id: preset.id, number, name: preset.name, colors: palette };
      }
      const { colors } = resizePaletteForProfile(preset, profile.maxColors, profile.paletteType);
      return { id: preset.id, number, name: preset.name, colors };
    },
    [activePalettePresetId, profile.defaultPaletteId, profile.maxColors, profile.paletteType, customPalettes, palette]
  );

  // Palette editing (forks read-only presets into "<name> changed (N)" custom presets)
  const applyPaletteMutation = useCallback(
    (nextColors: string[], nextRgb333: [number, number, number][]) => {
      if (profile.paletteType === 'msx2_rgb332') return; // SCREEN 8 is strictly read-only

      setPalette(nextColors);
      setRgb333(nextRgb333);
      setIsDirty(true);

      const builtInActive = BUILT_IN_PALETTES.find((p) => p.id === activePalettePresetId);
      if (builtInActive?.readOnly) {
        const prefix = `${builtInActive.name} changed (`;
        let maxNum = 0;
        for (const p of customPalettes) {
          if (p.name.startsWith(prefix) && p.name.endsWith(')')) {
            const numStr = p.name.slice(prefix.length, -1);
            const parsed = parseInt(numStr, 10);
            if (!Number.isNaN(parsed) && parsed > maxNum) maxNum = parsed;
          }
        }
        const newName = `${builtInActive.name} changed (${maxNum + 1})`;
        const forkedPreset: PalettePreset = {
          id: `pal-${Date.now()}`,
          name: newName,
          type: builtInActive.type,
          colors: [...nextColors],
          rgb333: nextRgb333.map((c) => [c[0], c[1], c[2]]),
          isCustom: true,
        };
        const updated = [forkedPreset, ...customPalettes];
        setCustomPalettes(updated);
        saveCustomPalettes(updated);
        setActivePalettePresetId(forkedPreset.id);
        assignPaletteToActiveTopDownPattern(forkedPreset.id);
        showToast(`Created preset: ${newName}`);
        return;
      }

      const customIdx = customPalettes.findIndex((p) => p.id === activePalettePresetId);
      if (customIdx >= 0) {
        const updated = customPalettes.map((p, i) =>
          i === customIdx
            ? {
                ...p,
                colors: [...nextColors],
                rgb333: nextRgb333.map((c) => [c[0], c[1], c[2]] as [number, number, number]),
              }
            : p
        );
        setCustomPalettes(updated);
        saveCustomPalettes(updated);
      }
    },
    [profile.paletteType, activePalettePresetId, customPalettes, assignPaletteToActiveTopDownPattern, showToast]
  );

  const handleUpdateRgb333 = (idx: number, r3: number, g3: number, b3: number) => {
    if (profile.paletteType === 'msx2_rgb332') return;
    const nextRgb = rgb333.map((c) => [c[0], c[1], c[2]] as [number, number, number]);
    nextRgb[idx] = [r3, g3, b3];
    const nextColors = [...palette];
    nextColors[idx] = rgb333ToHex(r3, g3, b3);
    applyPaletteMutation(nextColors, nextRgb);
  };

  const handleUpdateHex = (idx: number, hex: string) => {
    if (profile.paletteType === 'msx2_rgb332') return;
    const nextColors = [...palette];
    nextColors[idx] = hex;
    const nextRgb = rgb333.map((c) => [c[0], c[1], c[2]] as [number, number, number]);
    nextRgb[idx] = hexToRgb333(hex);
    applyPaletteMutation(nextColors, nextRgb);
  };

  const handleReorderPaletteColors = (fromIdx: number, toIdx: number) => {
    if (profile.paletteType === 'msx2_rgb332') return;
    if (fromIdx === toIdx) return;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= palette.length || toIdx >= palette.length) return;
    pushHistory();
    const nextColors = [...palette];
    const tmpColor = nextColors[fromIdx];
    nextColors[fromIdx] = nextColors[toIdx];
    nextColors[toIdx] = tmpColor;

    const nextRgb = rgb333.map((c) => [c[0], c[1], c[2]] as [number, number, number]);
    const tmpRgb = nextRgb[fromIdx];
    nextRgb[fromIdx] = nextRgb[toIdx];
    nextRgb[toIdx] = tmpRgb;

    applyPaletteMutation(nextColors, nextRgb);
    setPrimaryColor(toIdx);
    if (secondaryColor === toIdx) setSecondaryColor(fromIdx);
    else if (secondaryColor === fromIdx) setSecondaryColor(toIdx);
  };

  const handleLoadPalettePreset = (preset: PalettePreset) => {
    if (profile.paletteType === 'msx2_rgb332') return;
    pushHistory();
    const { colors, rgb333: nextRgb } = resizePaletteForProfile(
      preset,
      profile.maxColors,
      profile.paletteType
    );
    setPalette(colors);
    setRgb333(nextRgb);
    setActivePalettePresetId(preset.id);
    assignPaletteToActiveTopDownPattern(preset.id);
    showToast(`Applied palette: ${preset.name}`);
  };

  const handleSaveCustomPalette = (name: string) => {
    if (profile.paletteType === 'msx2_rgb332') return;
    const preset: PalettePreset = {
      id: `pal-${Date.now()}`,
      name,
      type: profile.paletteType,
      colors: [...palette],
      rgb333: rgb333.map((c) => [c[0], c[1], c[2]]),
      isCustom: true,
    };
    const next = [preset, ...customPalettes];
    setCustomPalettes(next);
    saveCustomPalettes(next);
    setActivePalettePresetId(preset.id);
    assignPaletteToActiveTopDownPattern(preset.id);
    showToast(`Saved palette: ${name}`);
  };

  const handleDeleteCustomPalette = (id: string) => {
    const next = customPalettes.filter((p) => p.id !== id);
    setCustomPalettes(next);
    saveCustomPalettes(next);
    if (profile.constraintMode === 'sprite_topdown') {
      setSpritePatterns((prev) =>
        prev.map((p) => (p.paletteId === id ? { ...p, paletteId: profile.defaultPaletteId } : p))
      );
    }
    if (activePalettePresetId === id) {
      const fallback = getPaletteById(profile.defaultPaletteId, next);
      const { colors, rgb333: nextRgb } = resizePaletteForProfile(
        fallback,
        profile.maxColors,
        profile.paletteType
      );
      setPalette(colors);
      setRgb333(nextRgb);
      setActivePalettePresetId(fallback.id);
    }
  };

  // Layer actions
  const handleAddLayer = (enableCC = false) => {
    if (profile.constraintMode === 'sprite_topdown') return;
    pushHistory();
    const idx = layers.length;
    const isMode2 = profile.constraintMode === 'sprite_mode2';
    const name = isMode2
      ? enableCC
        ? `Plane ${idx} (OR Overlay)`
        : `Plane ${idx}`
      : `Layer ${idx + 1}`;
    const newLayer = createEmptyLayer(
      `layer-${Date.now()}`,
      name,
      profile.width,
      profile.height,
      primaryColor & 0x0f,
      enableCC
    );
    if (profile.category === 'sprite') {
      const color = primaryColor & 0x0f;
      const pat: SpritePattern = {
        id: `pat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        pixels: new Uint8Array(profile.width * profile.height),
        spriteColor: color,
        rowColors: new Array(profile.height).fill(color),
        rowCC: new Array(profile.height).fill(enableCC),
      };
      newLayer.patternId = pat.id;
      setSpritePatterns((prev) => [...prev, pat]);
    }
    setLayers((prev) => [...prev, newLayer]);
    setActiveLayerId(newLayer.id);
    if (enableCC) showToast('Added Mode 2 plane with CC (OR) enabled (allocated new pattern)');
  };

  const handleDuplicateLayer = (id: string) => {
    if (profile.constraintMode === 'sprite_topdown') return;
    const src = layers.find((l) => l.id === id);
    if (!src) return;
    pushHistory();
    const dup = cloneLayer(src);
    dup.id = `layer-${Date.now()}`;
    dup.name = `${src.name} Copy`;
    // Duplicating a sprite layer keeps its shared patternId (or user can duplicate pattern in the pool)
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      const next = [...prev];
      next.splice(idx + 1, 0, dup);
      return next;
    });
    setActiveLayerId(dup.id);
  };

  // Sprite Pattern Pool actions
  const handleAddPattern = (count = 1) => {
    pushHistory();
    const color = primaryColor & 0x0f;
    const isTopDown = profile.constraintMode === 'sprite_topdown';
    const newPats: SpritePattern[] = Array.from({ length: count }, (_, i) => ({
      id: `pat-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Pattern ${spritePatterns.length + i}`,
      pixels: new Uint8Array(profile.width * profile.height),
      spriteColor: color,
      rowColors: new Array(profile.height).fill(color),
      rowCC: new Array(profile.height).fill(false),
      paletteId: isTopDown ? activePalettePresetId : undefined,
      maxLayers: isTopDown ? MSX2_SPRITE_MAX_PLANES : undefined,
    }));
    setSpritePatterns((prev) => [...prev, ...newPats]);
    if (count > 1) {
      showToast(`Added ${count} patterns (pool: ${spritePatterns.length + count})`);
    }
  };

  const handleDuplicatePattern = (patternId: string) => {
    const src = spritePatterns.find((p) => p.id === patternId);
    if (!src) return;
    pushHistory();
    const dup: SpritePattern = {
      id: `pat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${src.name} Copy`,
      pixels: new Uint8Array(src.pixels),
      spriteColor: src.spriteColor,
      rowColors: [...src.rowColors],
      rowCC: [...src.rowCC],
      paletteId: src.paletteId || (profile.constraintMode === 'sprite_topdown' ? activePalettePresetId : undefined),
      maxLayers:
        profile.constraintMode === 'sprite_topdown'
          ? src.maxLayers ?? MSX2_SPRITE_MAX_PLANES
          : src.maxLayers,
    };
    setSpritePatterns((prev) => [...prev, dup]);
    showToast(`Duplicated pattern into slot #${spritePatterns.length}`);
  };

  const handleImportTopDownChunks = (
    chunks: { name: string; pixels: Uint8Array }[],
    assignFirstToActive: boolean
  ) => {
    if (chunks.length === 0) return;
    pushHistory();
    const color = primaryColor & 0x0f;
    const baseTime = Date.now();
    const newPats: SpritePattern[] = chunks.map((ch, i) => ({
      id: `pat-${baseTime}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name: ch.name,
      pixels: new Uint8Array(ch.pixels),
      spriteColor: color,
      rowColors: new Array(profile.height).fill(color),
      rowCC: new Array(profile.height).fill(false),
      paletteId: activePalettePresetId,
      maxLayers: MSX2_SPRITE_MAX_PLANES,
    }));
    setSpritePatterns((prev) => [...prev, ...newPats]);
    if (assignFirstToActive) {
      const first = newPats[0];
      setLayers((prev) =>
        prev.map((l) =>
          l.id === activeLayerId
            ? {
                ...l,
                patternId: first.id,
                pixels: new Uint8Array(first.pixels),
                spriteColor: first.spriteColor,
                rowColors: [...first.rowColors],
                rowCC: [...first.rowCC],
              }
            : l
        )
      );
    }
    showToast(
      `Imported ${newPats.length} freeform sprite${newPats.length === 1 ? '' : 's'} into pattern pool`
    );
  };

  const handleChangePatternMaxLayers = (patternId: string, maxLayers: number) => {
    const clamped = Math.max(1, Math.min(MSX2_SPRITE_MAX_PLANES, Math.floor(maxLayers)));
    const target = spritePatterns.find((p) => p.id === patternId);
    if (!target || (target.maxLayers ?? MSX2_SPRITE_MAX_PLANES) === clamped) return;
    pushHistory();
    setSpritePatterns((prev) =>
      prev.map((p) => (p.id === patternId ? { ...p, maxLayers: clamped } : p))
    );
  };

  const handleDeletePattern = (patternId: string) => {
    if (spritePatterns.length <= 1) return;
    pushHistory();
    const nextPatterns = spritePatterns.filter((p) => p.id !== patternId);
    const fallback = nextPatterns[0];
    setSpritePatterns(nextPatterns);
    const fallbackLayerPatch = {
      patternId: fallback.id,
      pixels: new Uint8Array(fallback.pixels),
      spriteColor: fallback.spriteColor,
      rowColors: [...fallback.rowColors],
      rowCC: [...fallback.rowCC],
    };
    setSpriteFrames((prev) =>
      prev.map((f) => ({
        ...f,
        layers: f.layers.map((l) =>
          l.patternId === patternId
            ? { ...l, ...fallbackLayerPatch, pixels: new Uint8Array(fallback.pixels), rowColors: [...fallback.rowColors], rowCC: [...fallback.rowCC] }
            : l
        ),
      }))
    );
    setLayers((prev) =>
      prev.map((l) =>
        l.patternId === patternId
          ? { ...l, ...fallbackLayerPatch, pixels: new Uint8Array(fallback.pixels), rowColors: [...fallback.rowColors], rowCC: [...fallback.rowCC] }
          : l
      )
    );
    setAttachedPatterns((prev) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v !== patternId) next[k] = v;
      }
      return next;
    });
  };

  // Multi-pattern 3x3 editing handlers (MSX2 Sprite 16x16 Mode 2)
  const handleAttachPattern = (slotKey: string, patternId: string) => {
    if (slotKey === '0,0') return;
    if (!spritePatterns.some((p) => p.id === patternId)) return;
    pushHistory();
    setAttachedPatterns((prev) => ({ ...prev, [slotKey]: patternId }));
    const idx = spritePatterns.findIndex((p) => p.id === patternId);
    showToast(`Attached pattern #${idx.toString().padStart(2, '0')} to slot (${slotKey})`);
  };

  const handleMoveAttachedPattern = (fromKey: string, toKey: string) => {
    if (fromKey === toKey) return;
    const movingId = attachedPatterns[fromKey];
    if (!movingId) return;
    pushHistory();

    if (toKey === '0,0') {
      // Swap neighbor with center active layer's pattern
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      const centerPatId = activeLayer?.patternId;
      const movingPat = spritePatterns.find((p) => p.id === movingId);
      if (activeLayer && movingPat) {
        setLayers((prev) =>
          prev.map((l) =>
            l.id === activeLayerId
              ? {
                  ...l,
                  patternId: movingPat.id,
                  pixels: new Uint8Array(movingPat.pixels),
                  spriteColor: movingPat.spriteColor,
                  rowColors: [...movingPat.rowColors],
                  rowCC: [...movingPat.rowCC],
                }
              : l
          )
        );
        setAttachedPatterns((prev) => {
          const next = { ...prev };
          if (centerPatId) next[fromKey] = centerPatId;
          else delete next[fromKey];
          return next;
        });
        switchPaletteForPattern(movingPat);
        showToast('Swapped pattern with center active sprite');
      }
      return;
    }

    setAttachedPatterns((prev) => {
      const next = { ...prev };
      const targetId = next[toKey];
      next[toKey] = movingId;
      if (targetId) next[fromKey] = targetId;
      else delete next[fromKey];
      return next;
    });
  };

  const handleDetachPattern = (slotKey: string) => {
    if (!attachedPatterns[slotKey]) return;
    pushHistory();
    setAttachedPatterns((prev) => {
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
    showToast('Detached pattern from editing area');
  };

  const handleDetachAllPatterns = () => {
    const count = Object.keys(attachedPatterns).length;
    if (count === 0) return;
    pushHistory();
    setAttachedPatterns({});
    showToast(`Detached ${count} pattern${count === 1 ? '' : 's'} from editing area`);
  };

  const handleApplyMultiPatternEdits = useCallback(
    (edits: PatternPixelEdit[]) => {
      if (edits.length === 0) return;
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      const centerPatId = activeLayer?.patternId || null;

      // Group pixel edits by target patternId
      const grouped = new Map<string, PatternPixelEdit[]>();
      const rowColorChanges = new Map<string, Map<number, number>>();
      for (const ed of edits) {
        const targetId = ed.patternId ?? centerPatId;
        if (!targetId) continue;
        const list = grouped.get(targetId) || [];
        list.push(ed);
        grouped.set(targetId, list);
        if (ed.val === 1 && profile.constraintMode === 'sprite_mode2') {
          let rc = rowColorChanges.get(targetId);
          if (!rc) {
            rc = new Map<number, number>();
            rowColorChanges.set(targetId, rc);
          }
          rc.set(ed.y, ed.colorIdx & 0x0f);
        }
      }

      if (grouped.size === 0) return;

      setSpritePatterns((prev) =>
        prev.map((p) => {
          const list = grouped.get(p.id);
          const rc = rowColorChanges.get(p.id);
          if (!list && !rc) return p;
          const buf = new Uint8Array(p.pixels);
          if (list) {
            for (const ed of list) {
              if (ed.x >= 0 && ed.x < profile.width && ed.y >= 0 && ed.y < profile.height) {
                buf[ed.y * profile.width + ed.x] = ed.val;
              }
            }
          }
          const nextRowColors = rc ? [...p.rowColors] : p.rowColors;
          if (rc) {
            rc.forEach((color, y) => {
              nextRowColors[y] = color;
            });
          }
          return { ...p, pixels: buf, rowColors: nextRowColors };
        })
      );

      const applyEditsToLayer = (layer: EditorLayer): EditorLayer => {
        if (!layer.patternId) return layer;
        const list = grouped.get(layer.patternId);
        const rc = rowColorChanges.get(layer.patternId);
        if (!list && !rc) return layer;
        const buf = new Uint8Array(layer.pixels);
        if (list) {
          for (const ed of list) {
            if (ed.x >= 0 && ed.x < profile.width && ed.y >= 0 && ed.y < profile.height) {
              buf[ed.y * profile.width + ed.x] = ed.val;
            }
          }
        }
        const nextRowColors = rc ? [...layer.rowColors] : layer.rowColors;
        if (rc) {
          rc.forEach((color, y) => {
            nextRowColors[y] = color;
          });
        }
        return {
          ...layer,
          pixels: buf,
          rowColors: nextRowColors,
        };
      };

      setLayers((prev) => prev.map(applyEditsToLayer));
      setSpriteFrames((prev) =>
        prev.map((f) => ({
          ...f,
          layers: f.layers.map(applyEditsToLayer),
        }))
      );
    },
    [layers, activeLayerId, profile.constraintMode, profile.width, profile.height]
  );

  const handleReorderPattern = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= spritePatterns.length || toIdx >= spritePatterns.length) return;
    pushHistory();
    setSpritePatterns((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleAssignPatternToActiveLayer = (patternId: string) => {
    const pat = spritePatterns.find((p) => p.id === patternId);
    if (!pat) return;
    pushHistory();
    setLayers((prev) =>
      prev.map((l) =>
        l.id === activeLayerId
          ? {
              ...l,
              patternId: pat.id,
              pixels: new Uint8Array(pat.pixels),
              spriteColor: pat.spriteColor,
              rowColors: [...pat.rowColors],
              rowCC: [...pat.rowCC],
            }
          : l
      )
    );
    switchPaletteForPattern(pat);
  };

  // Animation frame actions
  const handleSelectFrame = (frameId: string) => {
    const frame = spriteFrames.find((f) => f.id === frameId);
    if (!frame) return;
    setIsPlaying(false);
    setActiveFrameId(frameId);
    const hydrated = hydrateLayersWithPatterns(frame.layers, spritePatterns);
    setLayers(hydrated);
    setActiveLayerId((prev) =>
      hydrated.some((l) => l.id === prev) ? prev : hydrated[hydrated.length - 1]?.id || ''
    );
    if (profile.constraintMode === 'sprite_topdown') {
      const patId = hydrated[0]?.patternId;
      const pat = patId ? spritePatterns.find((p) => p.id === patId) : undefined;
      switchPaletteForPattern(pat);
    }
  };

  const handleAddFrame = () => {
    pushHistory();
    const color = primaryColor & 0x0f;
    const pat: SpritePattern = {
      id: `pat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Frame ${spriteFrames.length + 1}`,
      pixels: new Uint8Array(profile.width * profile.height),
      spriteColor: color,
      rowColors: new Array(profile.height).fill(color),
      rowCC: new Array(profile.height).fill(false),
      paletteId: profile.constraintMode === 'sprite_topdown' ? activePalettePresetId : undefined,
      maxLayers: profile.constraintMode === 'sprite_topdown' ? MSX2_SPRITE_MAX_PLANES : undefined,
    };
    const layer = createEmptyLayer(
      `layer-${Date.now()}`,
      profile.constraintMode === 'sprite_mode2' ? 'Plane 0 (Base)' : 'Plane 0',
      profile.width,
      profile.height,
      primaryColor & 0x0f,
      false
    );
    layer.patternId = pat.id;
    const newFrame: SpriteFrame = {
      id: `frame-${Date.now()}`,
      name: `F${spriteFrames.length + 1}`,
      layers: [layer],
    };
    setSpritePatterns((prev) => [...prev, pat]);
    setSpriteFrames((prev) => [...prev, newFrame]);
    setActiveFrameId(newFrame.id);
    setLayers([layer]);
    setActiveLayerId(layer.id);
  };

  const handleDuplicateFrame = (frameId: string) => {
    const src = spriteFrames.find((f) => f.id === frameId);
    if (!src) return;
    pushHistory();
    const newLayers = src.layers.map((l) => {
      const copy = cloneLayer(l);
      copy.id = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return copy;
    });
    const newFrame: SpriteFrame = {
      id: `frame-${Date.now()}`,
      name: `${src.name} Copy`,
      layers: newLayers,
    };
    setSpriteFrames((prev) => [...prev, newFrame]);
    setActiveFrameId(newFrame.id);
    setLayers(hydrateLayersWithPatterns(newLayers, spritePatterns));
    setActiveLayerId(newLayers[newLayers.length - 1]?.id || '');
  };

  const handleDeleteFrame = (frameId: string) => {
    if (spriteFrames.length <= 1) return;
    pushHistory();
    const next = spriteFrames.filter((f) => f.id !== frameId);
    setSpriteFrames(next);
    if (activeFrameId === frameId) {
      const target = next[0];
      setActiveFrameId(target.id);
      const hydrated = hydrateLayersWithPatterns(target.layers, spritePatterns);
      setLayers(hydrated);
      setActiveLayerId(hydrated[hydrated.length - 1]?.id || '');
    }
  };

  const handleDeleteLayer = (id: string) => {
    if (layers.length <= 1) return;
    pushHistory();
    const next = layers.filter((l) => l.id !== id);
    setLayers(next);
    if (activeLayerId === id) {
      setActiveLayerId(next[next.length - 1].id);
    }
    if (isolateLayerId === id) setIsolateLayerId(null);
  };

  const handleMoveLayer = (id: string, dir: -1 | 1) => {
    const idx = layers.findIndex((l) => l.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= layers.length) return;
    pushHistory();
    setLayers((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleSetLayerSpriteColor = (id: string, color: number) => {
    const c = color & 0x0f;
    const target = layers.find((l) => l.id === id);
    const patId = profile.category === 'sprite' ? target?.patternId : undefined;
    pushHistory();
    if (patId) {
      setSpritePatterns((prev) =>
        prev.map((p) =>
          p.id === patId
            ? {
                ...p,
                spriteColor: c,
                rowColors:
                  profile.constraintMode === 'sprite_mode2'
                    ? p.rowColors.map(() => c)
                    : p.rowColors,
              }
            : p
        )
      );
      const apply = (l: EditorLayer): EditorLayer =>
        l.id === id || l.patternId === patId
          ? {
              ...l,
              spriteColor: c,
              rowColors:
                profile.constraintMode === 'sprite_mode2'
                  ? l.rowColors.map(() => c)
                  : l.rowColors,
            }
          : l;
      setLayers((prev) => prev.map(apply));
      setSpriteFrames((prev) =>
        prev.map((f) => ({ ...f, layers: f.layers.map(apply) }))
      );
      return;
    }
    setLayers((prev) =>
      prev.map((l) =>
        l.id === id
          ? {
              ...l,
              spriteColor: c,
              rowColors:
                profile.constraintMode === 'sprite_mode2'
                  ? l.rowColors.map(() => c)
                  : l.rowColors,
            }
          : l
      )
    );
  };

  const handleToggleLayerAllCC = (id: string, value: boolean) => {
    const target = layers.find((l) => l.id === id);
    const patId = profile.category === 'sprite' ? target?.patternId : undefined;
    pushHistory();
    if (patId) {
      setSpritePatterns((prev) =>
        prev.map((p) => (p.id === patId ? { ...p, rowCC: p.rowCC.map(() => value) } : p))
      );
      const apply = (l: EditorLayer): EditorLayer =>
        l.id === id || l.patternId === patId ? { ...l, rowCC: l.rowCC.map(() => value) } : l;
      setLayers((prev) => prev.map(apply));
      setSpriteFrames((prev) =>
        prev.map((f) => ({ ...f, layers: f.layers.map(apply) }))
      );
      return;
    }
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, rowCC: l.rowCC.map(() => value) } : l))
    );
  };

  const handleSetRowColor = (id: string, y: number, color: number) => {
    const c = color & 0x0f;
    const target = layers.find((l) => l.id === id);
    const patId = profile.category === 'sprite' ? target?.patternId : undefined;
    pushHistory();
    if (patId) {
      setSpritePatterns((prev) =>
        prev.map((p) => {
          if (p.id !== patId) return p;
          const rowColors = [...p.rowColors];
          rowColors[y] = c;
          return { ...p, rowColors };
        })
      );
      const apply = (l: EditorLayer): EditorLayer => {
        if (l.id !== id && l.patternId !== patId) return l;
        const rowColors = [...l.rowColors];
        rowColors[y] = c;
        return { ...l, rowColors };
      };
      setLayers((prev) => prev.map(apply));
      setSpriteFrames((prev) =>
        prev.map((f) => ({ ...f, layers: f.layers.map(apply) }))
      );
      return;
    }
    setLayers((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const rowColors = [...l.rowColors];
        rowColors[y] = c;
        return { ...l, rowColors };
      })
    );
  };

  const handleToggleRowCC = (id: string, y: number) => {
    const target = layers.find((l) => l.id === id);
    const patId = profile.category === 'sprite' ? target?.patternId : undefined;
    pushHistory();
    if (patId) {
      const nextVal = !(target?.rowCC[y] ?? false);
      setSpritePatterns((prev) =>
        prev.map((p) => {
          if (p.id !== patId) return p;
          const rowCC = [...p.rowCC];
          rowCC[y] = nextVal;
          return { ...p, rowCC };
        })
      );
      const apply = (l: EditorLayer): EditorLayer => {
        if (l.id !== id && l.patternId !== patId) return l;
        const rowCC = [...l.rowCC];
        rowCC[y] = nextVal;
        return { ...l, rowCC };
      };
      setLayers((prev) => prev.map(apply));
      setSpriteFrames((prev) =>
        prev.map((f) => ({ ...f, layers: f.layers.map(apply) }))
      );
      return;
    }
    setLayers((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const rowCC = [...l.rowCC];
        rowCC[y] = !rowCC[y];
        return { ...l, rowCC };
      })
    );
  };

  // Auto-fix tilemap clashes by keeping the 2 most common colors in every offending 8x1 row
  const handleAutoFixClashes = () => {
    if (clashes.length === 0) return;
    pushHistory();
    updateActiveLayerPixels((buf) => {
      for (const cl of clashes) {
        const startX = cl.tileX * 8;
        const rowStart = cl.absY * profile.width + startX;
        const counts = new Map<number, number>();
        for (let dx = 0; dx < 8; dx++) {
          const c = buf[rowStart + dx];
          counts.set(c, (counts.get(c) || 0) + 1);
        }
        const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        const c0 = sorted[0][0];
        const c1 = sorted[1][0];
        for (let dx = 0; dx < 8; dx++) {
          const val = buf[rowStart + dx];
          if (val !== c0 && val !== c1) buf[rowStart + dx] = c0;
        }
      }
    });
    showToast(`Fixed ${clashes.length} tile row clash(es)`);
  };

  const handleCaptureTileStamp = () => {
    const startX = activeTile.tx * 8;
    const startY = activeTile.ty * 8;
    const px = new Uint8Array(64);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        px[r * 8 + c] = composed[(startY + r) * profile.width + (startX + c)] || 0;
      }
    }
    const stamp: TileStamp = {
      id: `stamp-${Date.now()}`,
      name: `T${activeTile.tx},${activeTile.ty}`,
      pixels: px,
    };
    setStamps((prev) => [stamp, ...prev.slice(0, 11)]);
    setActiveStampId(stamp.id);
    showToast(`Captured tile ${stamp.name} — click canvas to stamp`);
  };

  // Save/load projects
  const currentDoc: ProjectDocument = useMemo(
    () => ({
      id: projectId,
      name: projectName,
      profileId: profile.id,
      profile,
      palette,
      rgb333,
      activePalettePresetId,
      layers,
      spritePatterns: profile.category === 'sprite' ? spritePatterns : undefined,
      spriteFrames: profile.category === 'sprite' ? spriteFrames : undefined,
      activeFrameId: profile.category === 'sprite' ? activeFrameId : undefined,
      updatedAt: Date.now(),
    }),
    [projectId, projectName, profile, palette, rgb333, activePalettePresetId, layers, spritePatterns, spriteFrames, activeFrameId]
  );

  const handleSaveCurrentProject = (name: string) => {
    setProjectName(name);
    const updated = saveProjectToStorage({ ...currentDoc, name });
    setSavedProjects(updated);
    setIsDirty(false);
    showToast(`Saved project "${name}"`);
  };

  const handleLoadProject = (raw: SerializedProject) => {
    setIsPlaying(false);
    const doc = deserializeProject(raw);
    setProjectId(doc.id);
    setProjectName(doc.name);
    setProfile(doc.profile);
    setPalette(doc.palette);
    setRgb333(doc.rgb333);
    setActivePalettePresetId(doc.activePalettePresetId || doc.profile.defaultPaletteId);
    if (doc.profile.category === 'sprite' && doc.spritePatterns && doc.spriteFrames && doc.spriteFrames.length > 0) {
      setSpritePatterns(doc.spritePatterns);
      setSpriteFrames(doc.spriteFrames);
      const targetFrameId = doc.activeFrameId && doc.spriteFrames.some((f) => f.id === doc.activeFrameId)
        ? doc.activeFrameId
        : doc.spriteFrames[0].id;
      setActiveFrameId(targetFrameId);
      const frame = doc.spriteFrames.find((f) => f.id === targetFrameId) || doc.spriteFrames[0];
      const hydrated = hydrateLayersWithPatterns(frame.layers, doc.spritePatterns);
      setLayers(hydrated);
      setActiveLayerId(hydrated[hydrated.length - 1]?.id || hydrated[0].id);
      if (doc.profile.constraintMode === 'sprite_topdown') {
        const patId = hydrated[0]?.patternId;
        const pat = patId ? doc.spritePatterns.find((p) => p.id === patId) : undefined;
        if (pat?.paletteId) {
          const preset = getPaletteById(pat.paletteId, customPalettes);
          const { colors, rgb333: nextRgb } = resizePaletteForProfile(
            preset,
            doc.profile.maxColors,
            doc.profile.paletteType
          );
          setPalette(colors);
          setRgb333(nextRgb);
          setActivePalettePresetId(preset.id);
        }
      }
    } else if (doc.profile.category === 'sprite') {
      // Legacy sprite project upgrade into shared pool
      const patterns: SpritePattern[] = doc.layers.map((l, idx) => ({
        id: `pat-${Date.now()}-${idx}`,
        name: l.name,
        pixels: new Uint8Array(l.pixels),
        spriteColor: l.spriteColor,
        rowColors: [...l.rowColors],
        rowCC: [...l.rowCC],
      }));
      const linked = doc.layers.map((l, idx) => ({ ...l, patternId: patterns[idx].id }));
      const frame: SpriteFrame = { id: `frame-${Date.now()}`, name: 'Frame 1', layers: linked };
      setSpritePatterns(patterns);
      setSpriteFrames([frame]);
      setActiveFrameId(frame.id);
      setLayers(linked);
      setActiveLayerId(linked[linked.length - 1]?.id || linked[0].id);
    } else {
      setSpritePatterns([]);
      setSpriteFrames([]);
      setActiveFrameId('');
      setLayers(doc.layers);
      setActiveLayerId(doc.layers[doc.layers.length - 1]?.id || doc.layers[0].id);
    }
    setIsolateLayerId(null);
    setAttachedPatterns({});
    setDraggingPoolPatternId(null);
    setActiveTool((prev) =>
      prev === 'move-pattern' &&
      !(
        (doc.profile.constraintMode === 'sprite_mode2' || doc.profile.constraintMode === 'sprite_topdown') &&
        doc.profile.width === 16 &&
        doc.profile.height === 16
      )
        ? 'pencil'
        : prev
    );
    setUndoStack([]);
    setRedoStack([]);
    setIsDirty(false);
    setCrtAspect(doc.profile.pixelAspectRatio < 1);
    if (doc.profile.constraintMode === 'sprite_topdown') {
      setInspectorTab('all');
    }
    showToast(`Opened "${doc.name}"`);
  };

  const handleDeleteProject = (id: string) => {
    setSavedProjects(deleteProjectFromStorage(id));
  };

  const handleCreateCustomProfile = (cp: EditorProfile) => {
    const next = [cp, ...customProfiles];
    setCustomProfiles(next);
    saveCustomProfiles(next);
    loadProfile(cp, false);
  };

  const handleDeleteCustomProfile = (id: string) => {
    const next = customProfiles.filter((p) => p.id !== id);
    setCustomProfiles(next);
    saveCustomProfiles(next);
  };

  const isSprite = profile.category === 'sprite';

  return (
    <div className="h-screen w-screen flex flex-col bg-[#111317] text-[#E6EAF0] overflow-hidden">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="h-12 shrink-0 px-5 border-b border-[#2A2F38] bg-[#181B20] flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <div className="flex items-center gap-2.5 text-[17px] font-bold tracking-tight text-[#E6EAF0] whitespace-nowrap shrink-0">
          <img
            src="./favicon.svg"
            alt=""
            width={32}
            height={32}
            className="w-8 h-8 shrink-0 [image-rendering:pixelated]"
          />
          <span>RasterLab</span>
        </div>

        {/* Zone 2: Clean single-line text navigation actions */}
        <nav className="flex items-center gap-6 text-[13px] font-medium text-[#9AA4B2] overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setProfilesInitialTab('projects');
              setProfilesOpen(true);
            }}
            className="hover:text-[#E6EAF0] transition-colors whitespace-nowrap shrink-0"
          >
            Projects
          </button>
          <button
            type="button"
            onClick={() => {
              setProfilesInitialTab('profiles');
              setProfilesOpen(true);
            }}
            className="hover:text-[#E6EAF0] transition-colors whitespace-nowrap shrink-0"
          >
            Profiles
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="hover:text-[#E6EAF0] transition-colors whitespace-nowrap shrink-0"
          >
            Import
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="hidden sm:inline-block hover:text-[#E6EAF0] transition-colors whitespace-nowrap shrink-0"
          >
            Shortcuts
          </button>
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="px-4 py-1.5 rounded-md bg-[#D99B26] text-[#111317] text-xs font-semibold hover:bg-[#E8AE3B] transition-colors whitespace-nowrap shrink-0"
          >
            Export
          </button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <ToolRail
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          brushSize={brushSize}
          onChangeBrushSize={setBrushSize}
          shapeFilled={shapeFilled}
          onToggleShapeFilled={() => setShapeFilled((v) => !v)}
          showPixelGrid={showPixelGrid}
          onTogglePixelGrid={() => setShowPixelGrid((v) => !v)}
          showTileGrid={showTileGrid}
          onToggleTileGrid={() => setShowTileGrid((v) => !v)}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onFlipH={() => {
            pushHistory();
            if (selection) {
              updateActiveLayerPixels((buf, layer) => {
                layer.pixels = flipBufferHorizontal(buf, profile.width, profile.height, selection);
              });
            } else if (isSprite) {
              const usedPatIds = new Set(
                layers.map((l) => l.patternId).filter((id): id is string => Boolean(id))
              );
              const nextPatterns = spritePatterns.map((p) =>
                usedPatIds.has(p.id)
                  ? { ...p, pixels: flipBufferHorizontal(p.pixels, profile.width, profile.height, null) }
                  : p
              );
              setSpritePatterns(nextPatterns);
              setLayers((prev) =>
                hydrateLayersWithPatterns(
                  prev.map((layer) =>
                    layer.patternId
                      ? layer
                      : { ...layer, pixels: flipBufferHorizontal(layer.pixels, profile.width, profile.height, null) }
                  ),
                  nextPatterns
                )
              );
              setSpriteFrames((prev) =>
                prev.map((f) => ({
                  ...f,
                  layers: hydrateLayersWithPatterns(f.layers, nextPatterns),
                }))
              );
            } else {
              setLayers((prev) =>
                prev.map((layer) => ({
                  ...layer,
                  pixels: flipBufferHorizontal(layer.pixels, profile.width, profile.height, null),
                }))
              );
            }
          }}
          onFlipV={() => {
            pushHistory();
            if (selection) {
              updateActiveLayerPixels((buf, layer) => {
                layer.pixels = flipBufferVertical(buf, profile.width, profile.height, selection);
              });
            } else if (isSprite) {
              const usedPatIds = new Set(
                layers.map((l) => l.patternId).filter((id): id is string => Boolean(id))
              );
              const nextPatterns = spritePatterns.map((p) =>
                usedPatIds.has(p.id)
                  ? {
                      ...p,
                      pixels: flipBufferVertical(p.pixels, profile.width, profile.height, null),
                      rowColors:
                        profile.constraintMode === 'sprite_mode2'
                          ? [...p.rowColors].reverse()
                          : p.rowColors,
                      rowCC:
                        profile.constraintMode === 'sprite_mode2'
                          ? [...p.rowCC].reverse()
                          : p.rowCC,
                    }
                  : p
              );
              setSpritePatterns(nextPatterns);
              setLayers((prev) =>
                hydrateLayersWithPatterns(
                  prev.map((layer) =>
                    layer.patternId
                      ? layer
                      : {
                          ...layer,
                          pixels: flipBufferVertical(layer.pixels, profile.width, profile.height, null),
                          rowColors:
                            profile.constraintMode === 'sprite_mode2'
                              ? [...layer.rowColors].reverse()
                              : layer.rowColors,
                          rowCC:
                            profile.constraintMode === 'sprite_mode2'
                              ? [...layer.rowCC].reverse()
                              : layer.rowCC,
                        }
                  ),
                  nextPatterns
                )
              );
              setSpriteFrames((prev) =>
                prev.map((f) => ({
                  ...f,
                  layers: hydrateLayersWithPatterns(f.layers, nextPatterns),
                }))
              );
            } else {
              setLayers((prev) =>
                prev.map((layer) => ({
                  ...layer,
                  pixels: flipBufferVertical(layer.pixels, profile.width, profile.height, null),
                }))
              );
            }
          }}
          onShiftH={(dx) => {
            pushHistory();
            if (isSprite) {
              const usedPatIds = new Set(
                layers.map((l) => l.patternId).filter((id): id is string => Boolean(id))
              );
              const nextPatterns = spritePatterns.map((p) =>
                usedPatIds.has(p.id)
                  ? { ...p, pixels: shiftBuffer(p.pixels, profile.width, profile.height, dx, 0) }
                  : p
              );
              setSpritePatterns(nextPatterns);
              setLayers((prev) =>
                hydrateLayersWithPatterns(
                  prev.map((layer) =>
                    layer.patternId
                      ? layer
                      : { ...layer, pixels: shiftBuffer(layer.pixels, profile.width, profile.height, dx, 0) }
                  ),
                  nextPatterns
                )
              );
              setSpriteFrames((prev) =>
                prev.map((f) => ({
                  ...f,
                  layers: hydrateLayersWithPatterns(f.layers, nextPatterns),
                }))
              );
            } else {
              setLayers((prev) =>
                prev.map((layer) => ({
                  ...layer,
                  pixels: shiftBuffer(layer.pixels, profile.width, profile.height, dx, 0),
                }))
              );
            }
          }}
          onShiftV={(dy) => {
            const rotateArray = <T,>(arr: T[], delta: number): T[] => {
              const len = arr.length;
              if (len === 0) return arr;
              return arr.map((_, i) => arr[(i - delta + len) % len]);
            };
            pushHistory();
            if (isSprite) {
              const usedPatIds = new Set(
                layers.map((l) => l.patternId).filter((id): id is string => Boolean(id))
              );
              const nextPatterns = spritePatterns.map((p) =>
                usedPatIds.has(p.id)
                  ? {
                      ...p,
                      pixels: shiftBuffer(p.pixels, profile.width, profile.height, 0, dy),
                      rowColors:
                        profile.constraintMode === 'sprite_mode2'
                          ? rotateArray(p.rowColors, dy)
                          : p.rowColors,
                      rowCC:
                        profile.constraintMode === 'sprite_mode2'
                          ? rotateArray(p.rowCC, dy)
                          : p.rowCC,
                    }
                  : p
              );
              setSpritePatterns(nextPatterns);
              setLayers((prev) =>
                hydrateLayersWithPatterns(
                  prev.map((layer) =>
                    layer.patternId
                      ? layer
                      : {
                          ...layer,
                          pixels: shiftBuffer(layer.pixels, profile.width, profile.height, 0, dy),
                          rowColors:
                            profile.constraintMode === 'sprite_mode2'
                              ? rotateArray(layer.rowColors, dy)
                              : layer.rowColors,
                          rowCC:
                            profile.constraintMode === 'sprite_mode2'
                              ? rotateArray(layer.rowCC, dy)
                              : layer.rowCC,
                        }
                  ),
                  nextPatterns
                )
              );
              setSpriteFrames((prev) =>
                prev.map((f) => ({
                  ...f,
                  layers: hydrateLayersWithPatterns(f.layers, nextPatterns),
                }))
              );
            } else {
              setLayers((prev) =>
                prev.map((layer) => ({
                  ...layer,
                  pixels: shiftBuffer(layer.pixels, profile.width, profile.height, 0, dy),
                }))
              );
            }
          }}
          onClearLayer={() => {
            pushHistory();
            updateActiveLayerPixels((buf) => {
              buf.fill(0);
            });
            showToast('Cleared active layer');
          }}
          isSpriteMode={isSprite}
          isMultiPatternMode={
            (profile.constraintMode === 'sprite_mode2' || profile.constraintMode === 'sprite_topdown') &&
            profile.width === 16 &&
            profile.height === 16
          }
          attachedCount={Object.keys(attachedPatterns).length}
          onDetachAllPatterns={handleDetachAllPatterns}
        />

        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <CanvasViewport
            profile={profile}
            palette={palette}
            layers={layers}
            activeLayerId={activeLayerId}
            isolateLayerId={isolateLayerId}
            activeTool={activeTool}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            brushSize={brushSize}
            shapeFilled={shapeFilled}
            mirrorH={false}
            mirrorV={false}
            showPixelGrid={showPixelGrid}
            showTileGrid={showTileGrid}
            showClashOverlay={showClashOverlay}
            strictTileMode={strictTileMode}
            crtAspect={crtAspect}
            onToggleCrtAspect={() => setCrtAspect((v) => !v)}
            selection={selection}
            onChangeSelection={setSelection}
            clashes={clashes}
            activeTile={activeTile}
            onSelectTile={(tx, ty) => setActiveTile({ tx, ty })}
            onBeginStroke={pushHistory}
            onUpdateActiveLayerPixels={updateActiveLayerPixels}
            onUpdateSpriteRowColor={handleSetRowColor}
            onPickColor={(colorIdx, isSec) => {
              if (isSec) setSecondaryColor(colorIdx);
              else setPrimaryColor(colorIdx);
            }}
            stampMode={activeStampPixels}
            onClearStamp={() => setActiveStampId(null)}
            onHoverRowChange={setHoverRow}
            spritePatterns={isSprite ? spritePatterns : undefined}
            attachedPatterns={attachedPatterns}
            draggingPoolPatternId={draggingPoolPatternId}
            onAttachPattern={handleAttachPattern}
            onMoveAttachedPattern={handleMoveAttachedPattern}
            onDetachPattern={handleDetachPattern}
            onApplyMultiPatternEdits={handleApplyMultiPatternEdits}
            onClearPoolDrag={() => setDraggingPoolPatternId(null)}
            activeFrameId={activeFrameId}
            clipboard={clipboard}
            onSetClipboard={setClipboard}
            onNotify={showToast}
          />

          {isSprite && (
            <SpritePoolDock
              profile={profile}
              palette={palette}
              patterns={spritePatterns}
              frames={spriteFrames}
              activeFrameId={activeFrameId}
              activeLayerId={activeLayerId}
              isPlaying={isPlaying}
              cycleLoop={cycleLoop}
              fps={animFps}
              onTogglePlay={() => setIsPlaying((v) => !v)}
              onToggleCycle={() => setCycleLoop((v) => !v)}
              onChangeFps={setAnimFps}
              onSelectFrame={handleSelectFrame}
              onAddFrame={handleAddFrame}
              onDuplicateFrame={handleDuplicateFrame}
              onDeleteFrame={handleDeleteFrame}
              onReorderPattern={handleReorderPattern}
              onAssignPatternToActiveLayer={handleAssignPatternToActiveLayer}
              onAddPattern={handleAddPattern}
              onDuplicatePattern={handleDuplicatePattern}
              onDeletePattern={handleDeletePattern}
              onDragPatternStart={setDraggingPoolPatternId}
              onDragPatternEnd={() => setDraggingPoolPatternId(null)}
              onChangePatternMaxLayers={
                profile.constraintMode === 'sprite_topdown' ? handleChangePatternMaxLayers : undefined
              }
              getPatternPalette={
                profile.constraintMode === 'sprite_topdown' ? getPatternPalette : undefined
              }
            />
          )}
        </div>

        {/* Right Inspector Panel */}
        <aside
          aria-label={
            profile.constraintMode === 'sprite_topdown'
              ? 'Color palette inspector'
              : 'Color palette and layers inspector'
          }
          className="w-[320px] shrink-0 bg-[#181B20] border-l border-[#2A2F38] flex flex-col overflow-hidden"
        >
          {/* Optional compact section switch (hidden in top-down sprite mode, which has no editable layers) */}
          {profile.constraintMode !== 'sprite_topdown' && (
            <div className="h-10 shrink-0 px-3 border-b border-[#2A2F38] flex items-center gap-1 bg-[#15181D]">
              {[
                { id: 'all', label: 'All' },
                { id: 'palette', label: 'Palette' },
                { id: 'layers', label: profile.constraintMode === 'sprite_mode2' ? 'OR Planes' : 'Layers' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInspectorTab(t.id as typeof inspectorTab)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    inspectorTab === t.id
                      ? 'bg-[#232830] text-[#E6EAF0]'
                      : 'text-[#8B95A5] hover:text-[#E6EAF0]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-[#2A2F38]">
            {(profile.constraintMode === 'sprite_topdown' ||
              inspectorTab === 'all' ||
              inspectorTab === 'palette') && (
              <PalettePanel
                profile={profile}
                palette={palette}
                rgb333={rgb333}
                primaryColor={primaryColor}
                secondaryColor={secondaryColor}
                onSelectPrimary={setPrimaryColor}
                onSelectSecondary={setSecondaryColor}
                onSwapColors={() => {
                  setPrimaryColor(secondaryColor);
                  setSecondaryColor(primaryColor);
                }}
                onUpdateColorRgb333={handleUpdateRgb333}
                onUpdateColorHex={handleUpdateHex}
                onReorderColors={handleReorderPaletteColors}
                activePalettePresetId={activePalettePresetId}
                onLoadPalettePreset={handleLoadPalettePreset}
                customPalettes={customPalettes}
                onSaveCustomPalette={handleSaveCustomPalette}
                onDeleteCustomPalette={handleDeleteCustomPalette}
              />
            )}

            {profile.constraintMode === 'sprite_topdown' && (() => {
              const activeLayer = layers.find((l) => l.id === activeLayerId);
              const activePat = activeLayer?.patternId
                ? spritePatterns.find((p) => p.id === activeLayer.patternId)
                : undefined;
              const currentMaxLayers =
                typeof activePat?.maxLayers === 'number' && Number.isFinite(activePat.maxLayers)
                  ? Math.max(1, Math.min(MSX2_SPRITE_MAX_PLANES, Math.floor(activePat.maxLayers)))
                  : MSX2_SPRITE_MAX_PLANES;
              return (
                <div className="p-3.5 flex flex-col gap-3">
                  {activePat && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-[#E6EAF0] truncate" title={activePat.name}>
                          {activePat.name}
                        </span>
                        <span className="text-[#8B95A5] shrink-0">Max layers</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#8B95A5]">
                          Hardware limit (1–{MSX2_SPRITE_MAX_PLANES})
                        </span>
                        <div className="flex items-center gap-0.5 bg-[#111317] border border-[#2A2F38] rounded p-0.5">
                          {[1, 2, 3, 4].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => handleChangePatternMaxLayers(activePat.id, n)}
                              className={`w-6 h-5 rounded font-mono tabular-nums text-[11px] transition-colors ${
                                currentMaxLayers === n
                                  ? 'bg-[#D99B26] text-[#111317] font-semibold'
                                  : 'text-[#9AA4B2] hover:text-[#E6EAF0]'
                              }`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-[#8B95A5] leading-relaxed">
                    Paint freely with all 16 colors. Hardware sprite layers are checked against each sprite&apos;s max layer limit on export, and palette indices are reordered to minimize stacked layers.
                  </p>
                </div>
              );
            })()}

            {profile.constraintMode !== 'sprite_topdown' &&
              (inspectorTab === 'all' || inspectorTab === 'layers') && (
              <LayersPanel
                profile={profile}
                palette={palette}
                layers={layers}
                activeLayerId={activeLayerId}
                isolateLayerId={isolateLayerId}
                primaryColor={primaryColor}
                hoverRow={hoverRow}
                spritePatterns={isSprite ? spritePatterns : undefined}
                onSelectLayer={setActiveLayerId}
                onToggleIsolate={(id) =>
                  setIsolateLayerId((prev) => (prev === id ? null : id))
                }
                onAddLayer={handleAddLayer}
                onDuplicateLayer={handleDuplicateLayer}
                onDeleteLayer={handleDeleteLayer}
                onMoveLayer={handleMoveLayer}
                onToggleVisible={(id) => {
                  setIsDirty(true);
                  setLayers((prev) =>
                    prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
                  );
                }}
                onToggleLock={(id) => {
                  setIsDirty(true);
                  setLayers((prev) =>
                    prev.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l))
                  );
                }}
                onRenameLayer={(id, name) => {
                  setIsDirty(true);
                  setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, name } : l)));
                }}
                onSetLayerSpriteColor={handleSetLayerSpriteColor}
                onToggleLayerAllCC={handleToggleLayerAllCC}
                onSetRowColor={handleSetRowColor}
                onToggleRowCC={handleToggleRowCC}
                onToggleLayerEarlyClock={(id) => {
                  setIsDirty(true);
                  setLayers((prev) =>
                    prev.map((l) => (l.id === id ? { ...l, earlyClock: !l.earlyClock } : l))
                  );
                }}
              />
            )}

            {profile.constraintMode === 'tilemap_8x1' && (
              <TilemapPanel
                profile={profile}
                palette={palette}
                composed={composed}
                activeTile={activeTile}
                clashes={clashes}
                showClashOverlay={showClashOverlay}
                onToggleClashOverlay={() => setShowClashOverlay((v) => !v)}
                strictTileMode={strictTileMode}
                onToggleStrictTileMode={() => setStrictTileMode((v) => !v)}
                stamps={stamps}
                activeStampId={activeStampId}
                onCaptureTileStamp={handleCaptureTileStamp}
                onSelectStamp={setActiveStampId}
                onDeleteStamp={(id) => {
                  setStamps((prev) => prev.filter((s) => s.id !== id));
                  if (activeStampId === id) setActiveStampId(null);
                }}
                onAutoFixClashes={handleAutoFixClashes}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Subtle transient confirmation toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-12 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-md bg-[#232830] border border-[#3A4250] text-xs text-[#E6EAF0] shadow-lg pointer-events-none"
        >
          {toast}
        </div>
      )}

      {/* Modals */}
      <ProfilesModal
        open={profilesOpen}
        initialTab={profilesInitialTab}
        activeProfileId={profile.id}
        customProfiles={customProfiles}
        savedProjects={savedProjects}
        hasUnsavedChanges={isDirty}
        onClose={() => setProfilesOpen(false)}
        onLoadProfile={loadProfile}
        onLoadSample={handleLoadSample}
        onCreateCustomProfile={handleCreateCustomProfile}
        onDeleteCustomProfile={handleDeleteCustomProfile}
        onLoadProject={handleLoadProject}
        onDeleteProject={handleDeleteProject}
        onSaveCurrentProject={handleSaveCurrentProject}
        onNewProject={() => {
          loadProfile(profile, false);
          showToast('Started new blank project');
        }}
        currentProjectName={projectName}
      />

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        documentData={currentDoc}
        layers={layers}
        palette={palette}
        rgb333={rgb333}
        profile={profile}
        crtAspect={crtAspect}
        spritePatterns={isSprite ? spritePatterns : undefined}
        spriteFrames={isSprite ? spriteFrames : undefined}
        customPalettes={customPalettes}
        activePalettePresetId={activePalettePresetId}
      />

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        profile={profile}
        palette={palette}
        onApplyQuantizedPixels={(px) => {
          pushHistory();
          updateActiveLayerPixels((buf, layer) => {
            if (isSprite && profile.constraintMode !== 'sprite_topdown') {
              for (let i = 0; i < px.length; i++) {
                buf[i] = px[i] > 0 ? 1 : 0;
              }
              // Assign dominant non-zero row color on MSX2 Mode 2
              if (profile.constraintMode === 'sprite_mode2') {
                for (let y = 0; y < profile.height; y++) {
                  const counts = new Map<number, number>();
                  for (let x = 0; x < profile.width; x++) {
                    const c = px[y * profile.width + x];
                    if (c > 0) counts.set(c, (counts.get(c) || 0) + 1);
                  }
                  const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
                  if (top) layer.rowColors[y] = top[0] & 0x0f;
                }
              }
            } else {
              buf.set(px);
            }
          });
          showToast('Imported & quantized image to active layer');
        }}
        onImportTopDownChunks={handleImportTopDownChunks}
        onImportProject={handleLoadProject}
        onImportCustomProfile={handleCreateCustomProfile}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
