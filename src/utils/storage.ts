import type {
  EditorProfile,
  PalettePreset,
  ProjectDocument,
  SerializedLayer,
  SerializedProject,
} from '../types/editor';

const KEY_PROJECTS = 'rasterlab_projects_v1';
const KEY_PALETTES = 'rasterlab_palettes_v1';
const KEY_PROFILES = 'rasterlab_profiles_v1';

function serializeLayer(l: ProjectDocument['layers'][number]): SerializedLayer {
  return {
    id: l.id,
    name: l.name,
    visible: l.visible,
    locked: l.locked,
    patternId: l.patternId,
    pixels: Array.from(l.pixels),
    spriteColor: l.spriteColor,
    rowColors: [...l.rowColors],
    rowCC: [...l.rowCC],
    earlyClock: l.earlyClock,
    ignoreCollision: l.ignoreCollision,
  };
}

function deserializeLayer(l: SerializedLayer): ProjectDocument['layers'][number] {
  return {
    id: l.id,
    name: l.name,
    visible: l.visible,
    locked: l.locked,
    patternId: l.patternId,
    pixels: Uint8Array.from(l.pixels),
    spriteColor: l.spriteColor,
    rowColors: [...l.rowColors],
    rowCC: [...l.rowCC],
    earlyClock: Boolean(l.earlyClock),
    ignoreCollision: Boolean(l.ignoreCollision),
  };
}

export function serializeProject(doc: ProjectDocument): SerializedProject {
  return {
    version: 1,
    id: doc.id,
    name: doc.name,
    profile: doc.profile,
    palette: [...doc.palette],
    rgb333: doc.rgb333.map((c) => [c[0], c[1], c[2]]),
    activePalettePresetId: doc.activePalettePresetId,
    layers: doc.layers.map(serializeLayer),
    spritePatterns: doc.spritePatterns?.map((p) => ({
      id: p.id,
      name: p.name,
      pixels: Array.from(p.pixels),
      spriteColor: p.spriteColor,
      rowColors: [...p.rowColors],
      rowCC: [...p.rowCC],
      paletteId: p.paletteId,
      maxLayers: p.maxLayers,
    })),
    spriteFrames: doc.spriteFrames?.map((f) => ({
      id: f.id,
      name: f.name,
      layers: f.layers.map(serializeLayer),
    })),
    activeFrameId: doc.activeFrameId,
    updatedAt: Date.now(),
  };
}

export function deserializeProject(raw: SerializedProject): ProjectDocument {
  const height = raw.profile.height;
  const allLayers = [
    ...raw.layers,
    ...(raw.spriteFrames ? raw.spriteFrames.flatMap((f) => f.layers) : []),
  ];
  return {
    id: raw.id,
    name: raw.name,
    profileId: raw.profile.id,
    profile: raw.profile,
    palette: [...raw.palette],
    rgb333: raw.rgb333.map((c) => [c[0], c[1], c[2]]),
    activePalettePresetId: raw.activePalettePresetId,
    layers: raw.layers.map(deserializeLayer),
    spritePatterns: raw.spritePatterns?.map((p) => {
      const ref = allLayers.find((l) => l.patternId === p.id);
      const spriteColor = p.spriteColor ?? ref?.spriteColor ?? 15;
      return {
        id: p.id,
        name: p.name,
        pixels: Uint8Array.from(p.pixels),
        spriteColor,
        rowColors: p.rowColors
          ? [...p.rowColors]
          : ref?.rowColors
          ? [...ref.rowColors]
          : new Array(height).fill(spriteColor),
        rowCC: p.rowCC
          ? [...p.rowCC]
          : ref?.rowCC
          ? [...ref.rowCC]
          : new Array(height).fill(false),
        paletteId: p.paletteId,
        maxLayers:
          typeof p.maxLayers === 'number' && Number.isFinite(p.maxLayers)
            ? Math.max(1, Math.min(4, Math.floor(p.maxLayers)))
            : undefined,
      };
    }),
    spriteFrames: raw.spriteFrames?.map((f) => ({
      id: f.id,
      name: f.name,
      layers: f.layers.map(deserializeLayer),
    })),
    activeFrameId: raw.activeFrameId,
    updatedAt: raw.updatedAt || Date.now(),
  };
}

export function loadSavedProjects(): SerializedProject[] {
  try {
    const raw = localStorage.getItem(KEY_PROJECTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProjectToStorage(doc: ProjectDocument): SerializedProject[] {
  const list = loadSavedProjects();
  const serialized = serializeProject(doc);
  const idx = list.findIndex((p) => p.id === serialized.id);
  const next = idx >= 0 ? list.map((p, i) => (i === idx ? serialized : p)) : [serialized, ...list];
  try {
    localStorage.setItem(KEY_PROJECTS, JSON.stringify(next.slice(0, 15)));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return next.slice(0, 15);
}

export function deleteProjectFromStorage(id: string): SerializedProject[] {
  const next = loadSavedProjects().filter((p) => p.id !== id);
  try {
    localStorage.setItem(KEY_PROJECTS, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function loadCustomPalettes(): PalettePreset[] {
  try {
    const raw = localStorage.getItem(KEY_PALETTES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPalettes(palettes: PalettePreset[]): void {
  try {
    localStorage.setItem(KEY_PALETTES, JSON.stringify(palettes));
  } catch {
    // Ignore
  }
}

export function loadCustomProfiles(): EditorProfile[] {
  try {
    const raw = localStorage.getItem(KEY_PROFILES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomProfiles(profiles: EditorProfile[]): void {
  try {
    localStorage.setItem(KEY_PROFILES, JSON.stringify(profiles));
  } catch {
    // Ignore
  }
}
