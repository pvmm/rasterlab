import type { EditorLayer, EditorProfile, SpriteFrame, SpritePattern } from '../types/editor';
import { levelsToGrb332Index } from './palettes';
import { createEmptyLayer } from '../utils/pixelEngine';

function paintPatternRows(layer: EditorLayer, width: number, rows: string[]) {
  rows.forEach((row, y) => {
    if (y >= layer.pixels.length / width) return;
    for (let x = 0; x < Math.min(width, row.length); x++) {
      if (row[x] !== '.' && row[x] !== ' ') {
        layer.pixels[y * width + x] = 1;
      }
    }
  });
}

function makePatternPixels(width: number, height: number, rows: string[]): Uint8Array {
  const px = new Uint8Array(width * height);
  rows.forEach((row, y) => {
    if (y >= height) return;
    for (let x = 0; x < Math.min(width, row.length); x++) {
      if (row[x] !== '.' && row[x] !== ' ') {
        px[y * width + x] = 1;
      }
    }
  });
  return px;
}

function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Builds the shared Sprite Pattern Table pool + animation frames for sprite profiles.
 * For MSX2 Sprite 16x16 Mode 2, creates a 3-frame animated starfighter where Frame 0 and Frame 1
 * share Pattern #0 (hull base) and animate the OR-stacked overlay patterns (#1, #2, #3, #4).
 */
export function buildInitialSpritePoolAndFrames(
  profile: EditorProfile,
  withSample: boolean,
  sampleId?: string
): { patterns: SpritePattern[]; frames: SpriteFrame[] } {
  const { width, height, constraintMode } = profile;

  if (!withSample) {
    const pat: SpritePattern = {
      id: createId('pat'),
      name: 'Pattern 0',
      pixels: new Uint8Array(width * height),
      spriteColor: 15,
      rowColors: new Array(height).fill(15),
      rowCC: new Array(height).fill(false),
      paletteId: profile.defaultPaletteId,
      maxLayers: constraintMode === 'sprite_topdown' ? 4 : undefined,
    };
    const layer = createEmptyLayer(
      createId('layer'),
      constraintMode === 'sprite_topdown' ? 'Sprite Layer' : 'Plane 0 (Base)',
      width,
      height,
      15,
      false
    );
    layer.patternId = pat.id;
    return {
      patterns: [pat],
      frames: [{ id: createId('frame'), name: 'Frame 1', layers: [layer] }],
    };
  }

  if (constraintMode === 'sprite_topdown') {
    const parseColorRows = (rows: string[]): Uint8Array => {
      const buf = new Uint8Array(width * height);
      rows.forEach((row, y) => {
        if (y >= height) return;
        for (let x = 0; x < Math.min(width, row.length); x++) {
          const ch = row[x];
          if (ch === '.' || ch === ' ') continue;
          const idx = parseInt(ch, 16);
          if (!Number.isNaN(idx)) buf[y * width + x] = idx & 0x0f;
        }
      });
      return buf;
    };

    if (sampleId === 'sample-flask-topdown') {
      const flaskPaletteId = 'v9938-default';
      const pFlaskA: SpritePattern = {
        id: createId('pat'),
        name: 'Flask Bubble 1',
        pixels: parseColorRows([
          '................',
          '.....111111.....',
          '....1FEEEEE1....',
          '.....1F..E1.....',
          '.....1F.FE1.....',
          '.....1F..E1.....',
          '....1F.9..E1....',
          '...1F....F.E1...',
          '..1F9999899961..',
          '.1F998888888661.',
          '.1F88F888988661.',
          '1F88888888886661',
          '1F88988F88986661',
          '1986666666666661',
          '.16666666666661.',
          '..111111111111..',
        ]),
        spriteColor: 15,
        rowColors: new Array(height).fill(15),
        rowCC: new Array(height).fill(false),
        paletteId: flaskPaletteId,
        maxLayers: 4,
      };

      const pFlaskB: SpritePattern = {
        id: createId('pat'),
        name: 'Flask Bubble 2',
        pixels: parseColorRows([
          '........9.......',
          '.....111111.....',
          '....1FEEEEE1....',
          '.....1F.FE1.....',
          '.....1F..E1.....',
          '.....1F9.E1.....',
          '....1F...FE1....',
          '...1F..9...E1...',
          '..1F9998999961..',
          '.1F988888988661.',
          '.1F888F88888661.',
          '1F8898888F886661',
          '1F88888988886661',
          '1986666666666661',
          '.16666666666661.',
          '..111111111111..',
        ]),
        spriteColor: 15,
        rowColors: new Array(height).fill(15),
        rowCC: new Array(height).fill(false),
        paletteId: flaskPaletteId,
        maxLayers: 4,
      };

      const makeFlaskLayer = (name: string, pat: SpritePattern): EditorLayer => ({
        id: createId('layer'),
        name,
        visible: true,
        locked: false,
        patternId: pat.id,
        pixels: new Uint8Array(pat.pixels),
        spriteColor: pat.spriteColor,
        rowColors: [...pat.rowColors],
        rowCC: [...pat.rowCC],
        earlyClock: false,
        ignoreCollision: false,
      });

      return {
        patterns: [pFlaskA, pFlaskB],
        frames: [
          { id: createId('frame'), name: 'Bubble 1', layers: [makeFlaskLayer('Sprite Layer', pFlaskA)] },
          { id: createId('frame'), name: 'Bubble 2', layers: [makeFlaskLayer('Sprite Layer', pFlaskB)] },
        ],
      };
    }

    const pIdle: SpritePattern = {
      id: createId('pat'),
      name: 'Hero Idle',
      pixels: parseColorRows([
        '......CCCC......',
        '.....C8888C.....',
        '....C844448C....',
        '....C4F22F4C....',
        '...C842AA248C...',
        '...C84F22F48C...',
        '....C222222C....',
        '..C8C268862C8C..',
        '.C88C26CC62C88C.',
        '.C4C.C2662C.C4C.',
        '..C..C2442C..C..',
        '.....C2222C.....',
        '.....C8..8C.....',
        '....C44..44C....',
        '....C88..88C....',
        '................',
      ]),
      spriteColor: 15,
      rowColors: new Array(height).fill(15),
      rowCC: new Array(height).fill(false),
      paletteId: profile.defaultPaletteId,
      maxLayers: 4,
    };

    const pStep: SpritePattern = {
      id: createId('pat'),
      name: 'Hero Step',
      pixels: parseColorRows([
        '................',
        '......CCCC......',
        '.....C8888C.....',
        '....C844448C....',
        '....C4F22F4C....',
        '...C842AA248C...',
        '...C84F22F48C...',
        '....C222222C....',
        '..C8C268862C8C..',
        '.C88C26CC62C88C.',
        '..C..C2662C..C..',
        '.....C2442C.....',
        '....C2C..C8C....',
        '...C44C..C44C...',
        '...C88C...C8C...',
        '................',
      ]),
      spriteColor: 15,
      rowColors: new Array(height).fill(15),
      rowCC: new Array(height).fill(false),
      paletteId: profile.defaultPaletteId,
      maxLayers: 4,
    };

    const makeTdLayer = (name: string, pat: SpritePattern): EditorLayer => ({
      id: createId('layer'),
      name,
      visible: true,
      locked: false,
      patternId: pat.id,
      pixels: new Uint8Array(pat.pixels),
      spriteColor: pat.spriteColor,
      rowColors: [...pat.rowColors],
      rowCC: [...pat.rowCC],
      earlyClock: false,
      ignoreCollision: false,
    });

    return {
      patterns: [pIdle, pStep],
      frames: [
        { id: createId('frame'), name: 'Idle', layers: [makeTdLayer('Sprite Layer', pIdle)] },
        { id: createId('frame'), name: 'Step', layers: [makeTdLayer('Sprite Layer', pStep)] },
      ],
    };
  }

  if (constraintMode === 'sprite_mode2' && width === 16 && height === 16) {
    const hullColors = [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 8, 8, 2, 8, 8, 0];
    const overlayColors = [4, 4, 8, 8, 4, 4, 4, 4, 4, 4, 4, 4, 8, 4, 2, 8];
    const overlayCC = [
      false, true, true, true, true, true, true, true,
      true, true, true, true, true, true, true, true,
    ];

    const pHullBase: SpritePattern = {
      id: createId('pat'),
      name: 'Hull Base',
      pixels: makePatternPixels(16, 16, [
        '.......##.......',
        '......####......',
        '......####......',
        '.....######.....',
        '.....######.....',
        '....########....',
        '..##.######.##..',
        '..############..',
        '.##############.',
        '.##############.',
        '####..####..####',
        '###..######..###',
        '##..###..###..##',
        '....##....##....',
        '....##....##....',
        '................',
      ]),
      spriteColor: hullColors[0],
      rowColors: [...hullColors],
      rowCC: new Array(16).fill(false),
    };

    const pOverlayLow: SpritePattern = {
      id: createId('pat'),
      name: 'OR Overlay A',
      pixels: makePatternPixels(16, 16, [
        '................',
        '.......##.......',
        '......####......',
        '......#..#......',
        '.....######.....',
        '....##.##.##....',
        '...###.##.###...',
        '...###.##.###...',
        '..###.####.###..',
        '####..####..####',
        '###...####...###',
        '##...##..##...##',
        '.....#....#.....',
        '....##....##....',
        '.....#....#.....',
        '......####......',
      ]),
      spriteColor: overlayColors[0],
      rowColors: [...overlayColors],
      rowCC: [...overlayCC],
    };

    const pOverlayHigh: SpritePattern = {
      id: createId('pat'),
      name: 'OR Overlay B',
      pixels: makePatternPixels(16, 16, [
        '................',
        '.......##.......',
        '......####......',
        '......#..#......',
        '.....######.....',
        '....##.##.##....',
        '...###.##.###...',
        '...###.##.###...',
        '..###.####.###..',
        '####..####..####',
        '###...####...###',
        '##...##..##...##',
        '....##....##....',
        '...###....###...',
        '....##....##....',
        '...###.##.###...',
      ]),
      spriteColor: overlayColors[0],
      rowColors: [...overlayColors],
      rowCC: [...overlayCC],
    };

    const pHullBoost: SpritePattern = {
      id: createId('pat'),
      name: 'Hull Pulse',
      pixels: makePatternPixels(16, 16, [
        '.......##.......',
        '......####......',
        '......####......',
        '.....######.....',
        '.....######.....',
        '....########....',
        '.###.######.###.',
        '.##############.',
        '.##############.',
        '################',
        '####..####..####',
        '###..######..###',
        '##..###..###..##',
        '....##....##....',
        '....###..###....',
        '.....#....#.....',
      ]),
      spriteColor: hullColors[0],
      rowColors: [...hullColors],
      rowCC: new Array(16).fill(false),
    };

    const pOverlayPulse: SpritePattern = {
      id: createId('pat'),
      name: 'OR Flare',
      pixels: makePatternPixels(16, 16, [
        '.......##.......',
        '......####......',
        '......####......',
        '......#..#......',
        '.....######.....',
        '....##.##.##....',
        '...###.##.###...',
        '..####.##.####..',
        '..###.####.###..',
        '####..####..####',
        '###...####...###',
        '##...##..##...##',
        '.....#....#.....',
        '....##....##....',
        '....##....##....',
        '....##.##.##....',
      ]),
      spriteColor: overlayColors[0],
      rowColors: [...overlayColors],
      rowCC: [...overlayCC],
    };

    const makePlane = (name: string, pat: SpritePattern): EditorLayer => ({
      id: createId('layer'),
      name,
      visible: true,
      locked: false,
      patternId: pat.id,
      pixels: new Uint8Array(pat.pixels),
      spriteColor: pat.spriteColor,
      rowColors: [...pat.rowColors],
      rowCC: [...pat.rowCC],
      earlyClock: false,
      ignoreCollision: false,
    });

    const f0: SpriteFrame = {
      id: createId('frame'),
      name: 'Idle 1',
      layers: [
        makePlane('Plane 0 (Base)', pHullBase),
        makePlane('Plane 1 (OR Overlay)', pOverlayLow),
      ],
    };

    // Frame 1 intentionally reuses pHullBase (Pattern #0) to showcase shared pool allocation!
    const f1: SpriteFrame = {
      id: createId('frame'),
      name: 'Idle 2',
      layers: [
        makePlane('Plane 0 (Base)', pHullBase),
        makePlane('Plane 1 (OR Overlay)', pOverlayHigh),
      ],
    };

    const f2: SpriteFrame = {
      id: createId('frame'),
      name: 'Boost',
      layers: [
        makePlane('Plane 0 (Base)', pHullBoost),
        makePlane('Plane 1 (OR Overlay)', pOverlayPulse),
      ],
    };

    return {
      patterns: [pHullBase, pOverlayLow, pOverlayHigh, pHullBoost, pOverlayPulse],
      frames: [f0, f1, f2],
    };
  }

  // Other sprite profiles (MSX1 8x8/16x16, MSX2 8x8): wrap sample layers in a shared pool
  const sampleLayers = buildSampleLayers(profile);
  const patterns: SpritePattern[] = [];
  const linkedLayers = sampleLayers.map((l, idx) => {
    const pat: SpritePattern = {
      id: createId('pat'),
      name: l.name || `Pattern ${idx}`,
      pixels: new Uint8Array(l.pixels),
      spriteColor: l.spriteColor,
      rowColors: [...l.rowColors],
      rowCC: [...l.rowCC],
    };
    patterns.push(pat);
    return { ...l, patternId: pat.id };
  });

  // For MSX2 8x8 sprite, add a subtle 2nd pulsing frame sharing Pattern #0
  if (constraintMode === 'sprite_mode2' && width === 8 && height === 8 && linkedLayers.length >= 2) {
    const pulseOverlay: SpritePattern = {
      id: createId('pat'),
      name: 'OR Gem Pulse',
      pixels: makePatternPixels(8, 8, [
        '..####..',
        '.##..##.',
        '.#.##.#.',
        '.#.##.#.',
        '.##..##.',
        '..####..',
        '...##...',
        '........',
      ]),
      spriteColor: linkedLayers[1].spriteColor,
      rowColors: [...linkedLayers[1].rowColors],
      rowCC: [...linkedLayers[1].rowCC],
    };
    patterns.push(pulseOverlay);
    const f1: SpriteFrame = {
      id: createId('frame'),
      name: 'Pulse',
      layers: [
        { ...linkedLayers[0], id: createId('layer'), pixels: new Uint8Array(linkedLayers[0].pixels), rowColors: [...linkedLayers[0].rowColors], rowCC: [...linkedLayers[0].rowCC] },
        { ...linkedLayers[1], id: createId('layer'), patternId: pulseOverlay.id, pixels: new Uint8Array(pulseOverlay.pixels), spriteColor: pulseOverlay.spriteColor, rowColors: [...pulseOverlay.rowColors], rowCC: [...pulseOverlay.rowCC] },
      ],
    };
    return {
      patterns,
      frames: [{ id: createId('frame'), name: 'Frame 1', layers: linkedLayers }, f1],
    };
  }

  return {
    patterns,
    frames: [{ id: createId('frame'), name: 'Frame 1', layers: linkedLayers }],
  };
}

/**
 * Generates authentic starter artwork tailored to each hardware profile.
 * Notably, MSX2 Sprite Mode 2 includes a real 2-plane + 3rd plane OR-stacked starfighter / mech
 * where Plane 1 sets CC=1 so overlapping bits combine (e.g., 2|4=6 Violet, 4|8=12 Orange, 2|8=10 Seafoam).
 */
export function buildSampleLayers(profile: EditorProfile): EditorLayer[] {
  const { width, height, constraintMode } = profile;

  if (constraintMode === 'sprite_mode2' && width === 16 && height === 16) {
    // Classic retro space knight / fighter demonstrating genuine MSX2 OR-color stacking!
    const planeA = createEmptyLayer(createId('layer'), 'Plane 0 (Base)', 16, 16, 2, false);
    const planeB = createEmptyLayer(createId('layer'), 'Plane 1 (OR Overlay)', 16, 16, 4, true);

    // Plane 0: Hull / Body & Blue/Amber accents
    paintPatternRows(planeA, 16, [
      '.......##.......',
      '......####......',
      '......####......',
      '.....######.....',
      '.....######.....',
      '....########....',
      '..##.######.##..',
      '..############..',
      '.##############.',
      '.##############.',
      '####..####..####',
      '###..######..###',
      '##..###..###..##',
      '....##....##....',
      '....##....##....',
      '................',
    ]);

    // Plane 0 row colors (0..15)
    planeA.rowColors = [
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 8, 8, 2, 8, 8, 0,
    ];
    planeA.rowCC = new Array(16).fill(false);

    // Plane 1: Cockpit, Wings & Thruster energy (CC=1 on overlapping rows!)
    // Where Plane 1 (color 4 Crimson) overlaps Plane 0 (color 2 Cobalt): 2 | 4 = 6 (Violet)!
    // Where Plane 1 (color 8 Amber) overlaps Plane 0 (color 4 Crimson): 4 | 8 = 12 (Orange)!
    // Where Plane 1 (color 4 Crimson) overlaps Plane 0 (color 8 Amber): 8 | 4 = 12 (Orange)!
    // Where Plane 1 (color 2 Cobalt) overlaps Plane 0 (color 8 Amber): 8 | 2 = 10 (Seafoam)!
    paintPatternRows(planeB, 16, [
      '................',
      '.......##.......',
      '......####......',
      '......#..#......',
      '.....######.....',
      '....##.##.##....',
      '...###.##.###...',
      '...###.##.###...',
      '..###.####.###..',
      '####..####..####',
      '###...####...###',
      '##...##..##...##',
      '.....#....#.....',
      '....##....##....',
      '.....#....#.....',
      '......####......',
    ]);

    planeB.rowColors = [
      4, 4, 8, 8, 4, 4, 4, 4, 4, 4, 4, 4, 8, 4, 2, 8,
    ];
    // Enable OR-color combination bit (CC=1) on all active stacked rows!
    planeB.rowCC = [
      false, true, true, true, true, true, true, true,
      true, true, true, true, true, true, true, true,
    ];

    return [planeA, planeB];
  }

  if (constraintMode === 'sprite_mode2' && width === 8 && height === 8) {
    const planeA = createEmptyLayer(createId('layer'), 'Plane 0 (Base)', 8, 8, 2, false);
    const planeB = createEmptyLayer(createId('layer'), 'Plane 1 (OR Gem)', 8, 8, 4, true);

    paintPatternRows(planeA, 8, [
      '..####..',
      '.######.',
      '########',
      '########',
      '########',
      '.######.',
      '..####..',
      '........',
    ]);
    planeA.rowColors = [2, 2, 2, 2, 8, 8, 2, 0];

    paintPatternRows(planeB, 8, [
      '........',
      '..####..',
      '.##..##.',
      '.##..##.',
      '..####..',
      '..####..',
      '...##...',
      '........',
    ]);
    planeB.rowColors = [4, 4, 8, 4, 4, 4, 4, 0];
    planeB.rowCC = [false, true, true, true, true, true, true, false];
    return [planeA, planeB];
  }

  if (constraintMode === 'sprite_mode1' && width === 16 && height === 16) {
    const body = createEmptyLayer(createId('layer'), 'Plane 0 (Hull)', 16, 16, 15, false);
    const accent = createEmptyLayer(createId('layer'), 'Plane 1 (Core)', 16, 16, 8, false);
    paintPatternRows(body, 16, [
      '.......##.......',
      '......####......',
      '.....######.....',
      '.....##..##.....',
      '....########....',
      '....########....',
      '...##########...',
      '..##.######.##..',
      '.###.######.###.',
      '###..######..###',
      '##..########..##',
      '#...###..###...#',
      '....##....##....',
      '................',
      '................',
      '................',
    ]);
    paintPatternRows(accent, 16, [
      '................',
      '................',
      '................',
      '.......##.......',
      '.......##.......',
      '......####......',
      '......####......',
      '................',
      '................',
      '................',
      '................',
      '................',
      '.....#....#.....',
      '....##....##....',
      '....##....##....',
      '.....#....#.....',
    ]);
    return [body, accent];
  }

  if (constraintMode === 'sprite_mode1' && width === 8 && height === 8) {
    const plane = createEmptyLayer(createId('layer'), 'Sprite Plane', 8, 8, 11, false);
    paintPatternRows(plane, 8, [
      '..####..',
      '.##..##.',
      '##.##.##',
      '########',
      '##.##.##',
      '.##..##.',
      '..####..',
      '........',
    ]);
    return [plane];
  }

  // SCREEN 8 (256-color GRB332) atmospheric sunset over cyber ocean
  if (profile.paletteType === 'msx2_rgb332') {
    const base = createEmptyLayer(createId('layer'), 'Background', width, height, 15, false);
    const px = base.pixels;
    const horizon = Math.floor(height * 0.62);
    const sunCx = Math.floor(width * 0.5);
    const sunCy = Math.floor(horizon - height * 0.08);
    const sunR = Math.floor(Math.min(width, height) * 0.22);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let colorIdx = 0;
        if (y < horizon) {
          const t = y / horizon;
          // Smooth sky ramp from deep indigo to violet to warm coral/amber near horizon
          const r = Math.min(7, Math.floor(1 + t * 6.5));
          const g = Math.min(7, Math.floor(0.2 + Math.pow(t, 1.8) * 3.8));
          const b = Math.min(3, Math.floor(2.6 - t * 1.6));
          colorIdx = levelsToGrb332Index(r, g, b);

          // Glowing sun disc with subtle scanline bands
          const dx = x - sunCx;
          const dy = y - sunCy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d <= sunR) {
            const st = (y - (sunCy - sunR)) / (sunR * 2);
            const bandCut = y > sunCy + 6 && ((y >> 1) % 3 === 0);
            if (!bandCut) {
              const sr = 7;
              const sg = Math.max(1, Math.min(7, Math.floor(7 - st * 5.2)));
              const sb = st < 0.28 ? 2 : st < 0.55 ? 1 : 0;
              colorIdx = levelsToGrb332Index(sr, sg, sb);
            }
          }

          // Distant crisp stars
          if (y < horizon * 0.55 && d > sunR + 12) {
            const hash = (x * 73856093) ^ (y * 19349663);
            if ((hash & 0x1ff) === 7) {
              colorIdx = levelsToGrb332Index(7, 7, 3);
            }
          }

          // Mountain silhouette
          const mHeight =
            Math.sin(x * 0.032) * 16 +
            Math.sin(x * 0.075 + 1.2) * 9 +
            Math.abs(Math.cos(x * 0.015)) * 14;
          if (y > horizon - mHeight * 0.9 && y < horizon) {
            colorIdx = levelsToGrb332Index(1, 0, 1);
          }
        } else {
          // Ocean reflection gradient
          const wt = (y - horizon) / (height - horizon);
          const dx = Math.abs(x - sunCx);
          const ripple = Math.sin(y * 0.7 + Math.sin(x * 0.06)) * (4 + wt * 22);
          const sunSpread = sunR * (0.45 + wt * 0.9);
          if (dx + ripple < sunSpread && (y & 1) === 0) {
            const gr = 7;
            const gg = Math.max(1, Math.min(6, Math.floor(5.5 - wt * 4.2)));
            const gb = Math.max(0, Math.floor(1.4 - wt * 1.4));
            colorIdx = levelsToGrb332Index(gr, gg, gb);
          } else {
            const r = Math.min(7, Math.floor(wt * 2.2));
            const g = Math.min(7, Math.floor(1 + (1 - wt) * 2.4));
            const b = Math.min(3, Math.floor(2 + (1 - wt) * 1.2));
            colorIdx = levelsToGrb332Index(r, g, b);
          }
        }
        px[y * width + x] = colorIdx;
      }
    }
    return [base];
  }

  // SCREEN 2 / SCREEN 4 Tilemap (strictly <= 2 colors per 8x1 row!)
  if (constraintMode === 'tilemap_8x1') {
    const base = createEmptyLayer(createId('layer'), 'Tilemap Layer', width, height, 15, false);
    const px = base.pixels;
    const isMsx1 = profile.paletteType === 'msx1_fixed';
    const sky = isMsx1 ? 4 : 1;
    const skyMid = isMsx1 ? 5 : 2;
    const star = isMsx1 ? 15 : 6;
    const brickMain = isMsx1 ? 6 : 3;
    const brickHi = isMsx1 ? 14 : 4;
    const groundDark = isMsx1 ? 1 : 0;
    const water = isMsx1 ? 7 : 8;
    const waterDark = isMsx1 ? 4 : 7;
    const gold = isMsx1 ? 10 : 12;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const ty = Math.floor(y / 8);
        const rx = x & 7;
        const ry = y & 7;

        // Upper sky tiles (pure 2-color per row: sky + star/dither)
        if (ty < 12) {
          if (ty < 4) {
            const starHit = ((x * 29 + y * 53) % 97 === 0) && rx === 3 && ry === 3;
            px[y * width + x] = starHit ? star : sky;
          } else if (ty < 8) {
            px[y * width + x] = sky;
          } else if (ty === 8) {
            // 2-color horizon dither band
            px[y * width + x] = (x + y) % 2 === 0 ? sky : skyMid;
          } else {
            px[y * width + x] = skyMid;
          }
        } else if (ty < 15) {
          // Castle / ruins wall row of crisp 8x8 stone tiles
          const isMortar = ry === 0 || (ty % 2 === 0 ? rx === 0 : rx === 4);
          px[y * width + x] = isMortar ? groundDark : (ry === 1 ? brickHi : brickMain);
        } else if (ty === 15) {
          // Top walkable ledge
          px[y * width + x] = ry < 2 ? gold : groundDark;
        } else if (ty < 20) {
          // Water / trench with 8x8 wave pattern (strictly 2 colors per row)
          const wave = ((rx + ty) % 8 === 0 && ry === 2) || ((rx + 4) % 8 === 0 && ry === 5);
          px[y * width + x] = wave ? water : waterDark;
        } else {
          // Solid lower masonry floor
          const isLine = ry === 0 || ry === 4 || (rx === 0 && ry < 4) || (rx === 4 && ry >= 4);
          px[y * width + x] = isLine ? groundDark : brickMain;
        }
      }
    }

    // Add a clean central archway pillar column (respecting 2 colors per 8x1 row)
    for (let ty = 6; ty < 15; ty++) {
      for (let tx of [6, 7, 24, 25]) {
        for (let ry = 0; ry < 8; ry++) {
          const y = ty * 8 + ry;
          for (let rx = 0; rx < 8; rx++) {
            const x = tx * 8 + rx;
            const border = rx === 0 || rx === 7 || ry === 0;
            px[y * width + x] = border ? groundDark : (tx % 2 === 0 ? brickHi : brickMain);
          }
        }
      }
    }
    return [base];
  }

  // SCREEN 5 / SCREEN 6 / SCREEN 7 Bitmap profiles
  const base = createEmptyLayer(createId('layer'), 'Background', width, height, 15, false);
  const px = base.pixels;
  const is4Color = profile.maxColors === 4;
  const horizon = Math.floor(height * 0.6);

  if (is4Color) {
    // High-res crisp 4-color architectural horizon for SCREEN 6 (512x212)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let c = 0;
        if (y < horizon) {
          const dx = x - width * 0.5;
          const dy = y - horizon * 0.72;
          const d = Math.sqrt((dx * 0.5) * (dx * 0.5) + dy * dy);
          if (d < 46) {
            c = d < 32 ? 3 : (x + y) % 2 === 0 ? 3 : 2;
          } else if (y > horizon - 28 - Math.sin(x * 0.018) * 18) {
            c = 1;
          } else if ((x + y) % 5 === 0 && y > horizon * 0.5) {
            c = 1;
          }
        } else {
          // Perspective grid lines in 4-tone amber/slate
          const depth = (y - horizon + 1) / (height - horizon);
          const gx = ((x - width / 2) / (0.18 + depth * 1.4));
          const isLine = Math.abs(Math.round(gx) % 28) < 1 || (Math.floor(Math.log(depth + 0.08) * 12) % 2 === 0 && Math.abs((Math.log(depth + 0.08) * 12) % 1) < 0.08);
          c = isLine ? 2 : (y - horizon) % 3 === 0 ? 1 : 0;
        }
        px[y * width + x] = c;
      }
    }
    return [base];
  }

  // SCREEN 5 / SCREEN 7 (16-color Horizon Sunset palette)
  const sunX = Math.floor(width * 0.5);
  const sunY = Math.floor(horizon - height * 0.1);
  const sunR = Math.floor(height * 0.24);
  const xScale = width > 320 ? 0.5 : 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let c = 0;
      if (y < horizon) {
        const t = y / horizon;
        const dither = (x + y) & 1;
        if (t < 0.25) c = 1;
        else if (t < 0.35) c = dither ? 1 : 2;
        else if (t < 0.58) c = 2;
        else if (t < 0.68) c = dither ? 2 : 3;
        else if (t < 0.88) c = 3;
        else c = dither ? 3 : 4;

        // Stars
        if (t < 0.45 && (((x * 41) ^ (y * 79)) & 0x3ff) === 13) c = 15;

        // Sun disc
        const dx = (x - sunX) * xScale;
        const dy = y - sunY;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < sunR) {
          const st = (y - (sunY - sunR)) / (sunR * 2);
          if (st < 0.35) c = 7;
          else if (st < 0.6) c = 6;
          else if (st < 0.82) c = 5;
          else c = 4;
        }

        // Far ridge silhouette
        const ridge =
          Math.sin(x * xScale * 0.035) * 14 +
          Math.cos(x * xScale * 0.09) * 8 +
          10;
        if (y > horizon - ridge && y < horizon) {
          c = 1;
        }
      } else {
        const wt = (y - horizon) / (height - horizon);
        const dx = Math.abs((x - sunX) * xScale);
        const wave = Math.sin(y * 0.65) * (3 + wt * 14);
        if (dx + wave < sunR * (0.4 + wt * 0.7) && ((y & 1) === 0)) {
          c = wt < 0.35 ? 6 : wt < 0.7 ? 5 : 4;
        } else if (wt < 0.2) {
          c = 9;
        } else if (wt < 0.5) {
          c = ((x + y) & 1) && wt > 0.36 ? 8 : 9;
        } else {
          c = 8;
        }
      }
      px[y * width + x] = c;
    }
  }

  return [base];
}

export interface SampleProjectEntry {
  id: string;
  name: string;
  profileId: string;
  paletteId?: string;
  category: EditorProfile['category'];
  description: string;
  frameCount?: number;
}

export const SAMPLE_PROJECTS: SampleProjectEntry[] = [
  {
    id: 'sample-flask-topdown',
    name: 'RasterLab Flask',
    profileId: 'msx2-sprite-16x16-topdown',
    paletteId: 'v9938-default',
    category: 'sprite',
    description: '2-frame animated 16×16 Erlenmeyer flask with bubbling red liquid and specular glass highlights.',
    frameCount: 2,
  },
  {
    id: 'sample-hero-topdown',
    name: 'Golden Golem (Top-Down)',
    profileId: 'msx2-sprite-16x16-topdown',
    category: 'sprite',
    description: '2-frame top-down RPG character painted freely with 16 colors, ready for Mode 2 layer compilation.',
    frameCount: 2,
  },
  {
    id: 'sample-starfighter-m2',
    name: 'OR-Stacked Starfighter',
    profileId: 'msx2-sprite-16x16',
    category: 'sprite',
    description: '3-frame animated fighter demonstrating shared pattern reuse and CC=1 bitwise-OR color stacking.',
    frameCount: 3,
  },
  {
    id: 'sample-gem-m2',
    name: 'OR-Stacked Gem',
    profileId: 'msx2-sprite-8x8',
    category: 'sprite',
    description: 'Compact 2-frame 8×8 Mode 2 sprite combining base and CC=1 overlay planes.',
    frameCount: 2,
  },
  {
    id: 'sample-fighter-m1',
    name: 'Mode 1 Fighter',
    profileId: 'msx1-sprite-16x16',
    category: 'sprite',
    description: 'Classic 2-plane TMS9918A 16×16 sprite with solid hull and accent planes.',
    frameCount: 1,
  },
  {
    id: 'sample-orb-m1',
    name: 'Mode 1 Orb',
    profileId: 'msx1-sprite-8x8',
    category: 'sprite',
    description: 'Single-plane 8×8 MSX1 monochrome hardware sprite.',
    frameCount: 1,
  },
  {
    id: 'sample-screen2-ruins',
    name: 'SCREEN 2 Ruins',
    profileId: 'msx1-screen2',
    category: 'tilemap',
    description: 'MSX1 256×192 tilemap with stone archway, stars, and wave trench within 2 colors per 8×1 row.',
  },
  {
    id: 'sample-screen4-ruins',
    name: 'SCREEN 4 Ruins',
    profileId: 'msx2-screen4',
    category: 'tilemap',
    description: 'MSX2 256×192 tilemap styled with a custom V9938 Mecha Slate RGB333 palette.',
  },
  {
    id: 'sample-screen5-sunset',
    name: 'SCREEN 5 Sunset',
    profileId: 'msx2-screen5',
    category: 'bitmap',
    description: '256×212 16-color dithered sunset and ocean reflection.',
  },
  {
    id: 'sample-screen6-horizon',
    name: 'SCREEN 6 Horizon Grid',
    profileId: 'msx2-screen6',
    category: 'bitmap',
    description: 'High-res 512×212 4-color architectural horizon with perspective grid.',
  },
  {
    id: 'sample-screen7-sunset',
    name: 'SCREEN 7 Sunset',
    profileId: 'msx2-screen7',
    category: 'bitmap',
    description: 'High-res 512×212 16-color sunset over ocean with CRT aspect proportions.',
  },
  {
    id: 'sample-screen8-sunset',
    name: 'SCREEN 8 Cyber Sunset',
    profileId: 'msx2-screen8',
    category: 'bitmap',
    description: 'Direct-color 256-color GRB332 sunset with scanline sun disc and shimmering waves.',
  },
];

