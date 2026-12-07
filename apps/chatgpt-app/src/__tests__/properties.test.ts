import { WOODFISH_PALETTES } from '@woodfish/theme-core';
import {
  CODEX_STYLE_NAMES,
  applyCodexSettingsPatch,
  buildCodexCss,
  buildPaletteVariables,
  composeCodexCoreView,
  normalizeCodexSettings,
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

describe('Codex adapter caching, isolation, and normalization properties', () => {
  it('isolates buildPaletteVariables and buildCodexCss caches across mutations and evictions', () => {
    for (const palette of WOODFISH_PALETTES) {
      const vars = buildPaletteVariables(palette);
      const savedAccent = vars['--codex-base-accent'];
      vars['--codex-base-accent'] = 'mutated';
      vars['--injected'] = 'evil';
      const again = buildPaletteVariables(palette);
      expect(again['--codex-base-accent']).toBe(savedAccent);
      expect(again['--injected']).toBeUndefined();
    }

    const darkSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'dark').map((p) => p.slug);
    const lightSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'light').map((p) => p.slug);
    const rng = makeRng(0xc0de7);

    // Exercise > 80 distinct views to trigger > 64 cache clearing repeatedly
    for (let i = 0; i < 90; i += 1) {
      const settings = normalizeCodexSettings({
        palette: {
          dark: darkSlugs[i % darkSlugs.length],
          light: lightSlugs[i % lightSlugs.length],
        },
        customCss: [`.c-${i} { opacity: ${(i % 10) / 10}; }`],
      });
      const squircleEnabled = i % 3 !== 0;
      const view = composeCodexCoreView(settings, {
        'squircle-corners': {
          enabled: squircleEnabled,
          scale: 1 + rng() * 1.4,
          shape: ['soft', 'squircle', 'strong', 'extreme'][i % 4],
          scanHardcoded: true,
        },
        'code-gradient': { enabled: true, glow: i % 2 === 0, glowIntensity: 0.5 + (i % 5) * 0.4 },
        background: { enabled: i % 2 === 1, opacity: 0.15, blur: 10, mask: 0.35 },
      });
      const built = buildCodexCss(view);
      expect(Object.keys(built).sort()).toEqual([...CODEX_STYLE_NAMES].sort());
      for (const style of Object.values(built)) {
        expect(hasBalancedBraces(style)).toBe(true);
        expect(style).not.toContain('NaN');
        expect(style).not.toContain('undefined');
      }
      if (squircleEnabled) {
        expect(built.corners).toContain('@supports (corner-shape: squircle)');
      } else {
        expect(built.corners).toBe('');
      }
      // Mutate returned record and confirm cache isolation
      const savedPalette = built.palette;
      built.palette = 'mutated';
      expect(buildCodexCss(view).palette).toBe(savedPalette);
    }
  });

  it('keeps normalizeCodexSettings idempotent and enforces strict dark/light mode separation', () => {
    const darkSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'dark').map((p) => p.slug);
    const lightSlugs = WOODFISH_PALETTES.filter((p) => p.type === 'light').map((p) => p.slug);
    const rng = makeRng(0x5e77);
    const allChoices = [...darkSlugs, ...lightSlugs, 'unknown', null, '', 42];

    for (let i = 0; i < 150; i += 1) {
      const raw = {
        palette: {
          dark: allChoices[Math.floor(rng() * allChoices.length)],
          light: allChoices[Math.floor(rng() * allChoices.length)],
        },
        backgroundImage: i % 4 === 0 ? 'a1b2c3d4e5f6' : i % 4 === 1 ? 'bad-id' : 'caiyun',
        customCss: [
          '.ok { color: red; }',
          '/* </style><script>alert(1)</script> */',
          'body { background: url(https://example.invalid); }',
        ],
      };
      const norm = normalizeCodexSettings(raw);
      expect(normalizeCodexSettings(norm)).toEqual(norm);
      if (norm.palette.dark !== null) expect(darkSlugs).toContain(norm.palette.dark);
      if (norm.palette.light !== null) expect(lightSlugs).toContain(norm.palette.light);
      expect(norm.customCss).toEqual(['.ok { color: red; }']);

      // Applying a swapped-mode patch must never corrupt mode assignment
      const patched = applyCodexSettingsPatch(norm, {
        palette: {
          dark: lightSlugs[i % lightSlugs.length],
          light: darkSlugs[i % darkSlugs.length],
        },
      });
      expect(patched.palette).toEqual(norm.palette);
    }
  });
});
