import { WOODFISH_PALETTES } from '@woodfish/theme-core';
import {
  blurColorControl,
  createColorControlState,
  focusColorControl,
  inputColorControl,
  keyDownColorControl,
  pickColorControl,
  syncColorControlValue,
} from '../client/colorControlState';
import {
  DSH_STYLE_NAMES,
  buildDshCss,
  composeDshCoreView,
  fromPersistedConfig,
  normalizeDshSettings,
  toPersistedConfig,
} from '../index';

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hasBalancedBraces(css: string): boolean {
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

describe('dsh-web CSS caching, config roundtrip, and ColorControlState properties', () => {
  it('isolates buildDshCss cache across mutations and evictions while honoring squircle toggle', () => {
    const darkSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'dark').map((p) => p.slug);
    const lightSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'light').map((p) => p.slug);
    const rng = makeRng(0xd54001);

    for (let i = 0; i < 85; i += 1) {
      const settings = normalizeDshSettings({
        palette: {
          dark: darkSlugs[i % darkSlugs.length],
          light: lightSlugs[i % lightSlugs.length],
        },
        customCss: [`.dsh-${i} { opacity: 0.9; }`],
      });
      const squircleEnabled = i % 3 !== 0;
      const view = composeDshCoreView(settings, {
        'squircle-corners': {
          enabled: squircleEnabled,
          scale: 1 + rng() * 1.4,
          shape: ['soft', 'squircle', 'strong', 'extreme'][i % 4],
          scanHardcoded: true,
        },
        'code-gradient': { enabled: true, glow: i % 2 === 0, glowIntensity: 1 + (i % 3) * 0.5 },
        background: { enabled: i % 2 === 1, opacity: 0.15, blur: 10, mask: 0.35 },
      });
      const built = buildDshCss(view);
      expect(Object.keys(built).sort()).toEqual([...DSH_STYLE_NAMES].sort());
      for (const css of Object.values(built)) {
        expect(hasBalancedBraces(css)).toBe(true);
        expect(css).not.toContain('NaN');
        expect(css).not.toContain('undefined');
      }
      if (squircleEnabled) {
        expect(built.corners).toContain('@supports (corner-shape: squircle)');
        expect(built.corners).toContain('--dsw-corner-shape:');
      } else {
        expect(built.corners).toBe('');
      }
      const savedPalette = built.palette;
      built.palette = 'mutated';
      expect(buildDshCss(view).palette).toBe(savedPalette);
    }
  });

  it('round-trips settings through persisted flat config and survives corrupt effectsJson', () => {
    const darkSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'dark').map((p) => p.slug);
    const lightSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'light').map((p) => p.slug);
    const rng = makeRng(0xd54002);

    for (let i = 0; i < 150; i += 1) {
      const settings = normalizeDshSettings({
        palette: {
          dark: i % 5 === 0 ? null : darkSlugs[Math.floor(rng() * darkSlugs.length)],
          light: i % 5 === 1 ? null : lightSlugs[Math.floor(rng() * lightSlugs.length)],
        },
        backgroundImage: i % 3 === 0 ? '0123456789abcdef' : i % 3 === 1 ? 'gradient' : 'caiyun',
        customCss: i % 2 === 0 ? `.ok-${i} { color: red; }` : '',
        userCss: `:root { --woodfish-caret-width: ${2 + (i % 10)}px; }`,
        effects: {
          'squircle-corners': { enabled: i % 2 === 0, scale: 1.78 },
        },
      });
      const persisted = toPersistedConfig(settings);
      const roundTripped = fromPersistedConfig(persisted);
      expect(roundTripped).toEqual(settings);
      expect(normalizeDshSettings(roundTripped)).toEqual(settings);
    }

    // Corrupt JSON and swapped modes never throw or leak invalid palettes
    const recovered = fromPersistedConfig({
      paletteDark: lightSlugs[0],
      paletteLight: darkSlugs[0],
      backgroundImage: '../escape',
      customCss: '/* </style><script>alert(1)</script> */',
      effectsJson: '{not-json',
    });
    expect(darkSlugs).toContain(recovered.palette.dark);
    expect(lightSlugs).toContain(recovered.palette.light);
    expect(recovered.backgroundImage).toBe('caiyun');
    expect(recovered.customCss).toEqual([]);
    expect(recovered.effects).toEqual({});
  });

  it('preserves ColorControlState editing, Escape rollback, and blur/Enter commit invariants', () => {
    const rng = makeRng(0xc010a);
    const validColors = ['#ff79c6', '#69c3ff', '#3cec85', 'rgb(10, 20, 30)', 'rebeccapurple'];
    const invalidDrafts = ['', '#', '#12345', 'rgb(10.5.5, 0, 0)', 'not-a-color'];

    for (let trial = 0; trial < 200; trial += 1) {
      let persisted = validColors[trial % validColors.length];
      let state = createColorControlState(persisted);
      for (let step = 0; step < 12; step += 1) {
        const op = Math.floor(rng() * 7);
        if (op === 0) {
          state = focusColorControl(state, persisted);
          expect(state.editing).toBe(true);
        } else if (op === 1) {
          const next = validColors[Math.floor(rng() * validColors.length)];
          const tr = inputColorControl(state, next, persisted);
          state = tr.state;
          if (tr.emit) persisted = tr.emit.value;
          expect(state.editing).toBe(true);
        } else if (op === 2) {
          const bad = invalidDrafts[Math.floor(rng() * invalidDrafts.length)];
          const tr = inputColorControl(state, bad, persisted);
          expect(tr.emit).toBeNull();
          state = tr.state;
        } else if (op === 3) {
          const ext = validColors[Math.floor(rng() * validColors.length)];
          const prevDraft = state.draft;
          const synced = syncColorControlValue(state, ext);
          if (state.editing) expect(synced.draft).toBe(prevDraft);
          state = synced;
        } else if (op === 4) {
          const next = validColors[Math.floor(rng() * validColors.length)];
          const tr = pickColorControl(next);
          state = tr.state;
          persisted = tr.emit!.value;
          expect(state.editing).toBe(false);
        } else if (op === 5) {
          const wasEditing = state.editing;
          const snapshot = wasEditing ? state.initialValue : persisted;
          const tr = keyDownColorControl(state, 'Escape', persisted)!;
          state = tr.state;
          expect(state.editing).toBe(false);
          expect(state.pendingPersist).toBe(false);
          expect(state.draft).toBe(snapshot);
          if (tr.emit) {
            expect(tr.emit.immediate).toBe(true);
            persisted = tr.emit.value;
          }
          expect(persisted).toBe(snapshot);
        } else {
          const tr =
            rng() > 0.5
              ? blurColorControl(state, persisted)
              : keyDownColorControl(state, 'Enter', persisted)!;
          const hadPending = state.pendingPersist;
          state = tr.state;
          expect(state.editing).toBe(false);
          expect(state.pendingPersist).toBe(false);
          if (hadPending) {
            expect(tr.emit?.immediate).toBe(true);
          }
          if (tr.emit) persisted = tr.emit.value;
        }
      }
    }
  });
});
