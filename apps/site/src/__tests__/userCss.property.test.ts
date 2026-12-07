import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import {
  WOODFISH_PALETTES,
  containsUnsafeCss,
  effectValuesFromCss,
  normalizeEffectManifest,
} from '@woodfish/theme-core';
import { SQUIRCLE_SHAPES } from '@woodfish/renderer-runtime';
import { getCopy } from '../i18n/copy';
import {
  DEFAULT_LAB_STATE,
  HOST_IDS,
  INSTALL_HOSTS,
  LANGS,
  REVEAL_STYLES,
  TRAIL_STYLES,
  normalizeLabState,
} from '../state/labState';
import { getHostSetupConfigs } from '../theme/hostConfigs';
import { resolveActivePalette } from '../theme/themeJson';
import { buildUserCss } from '../theme/userCss';

describe('user.css safety guard & 7-host config invariants', () => {
  it('always emits CSS that passes theme-core containsUnsafeCss guard', () => {
    const looseStateArb = fc.record({
      theme: fc.constantFrom(...WOODFISH_PALETTES.map((p) => p.slug), 'custom', 'unknown'),
      host: fc.constantFrom(...HOST_IDS),
      gradient: fc.boolean(),
      glow: fc.boolean(),
      glowIntensity: fc.double({ min: -50, max: 50 }),
      angle: fc.double({ min: -500, max: 1000 }),
      hueShift: fc.double({ min: -100, max: 500 }),
      lightnessDelta: fc.double({ min: -2, max: 2 }),
      neutralChroma: fc.double({ min: -2, max: 2 }),
      squircle: fc.boolean(),
      squircleScale: fc.double({ min: -5, max: 10 }),
      squircleShape: fc.constantFrom(...SQUIRCLE_SHAPES, 'invalid' as never),
      bg: fc.boolean(),
      bgOpacity: fc.double({ min: -2, max: 5 }),
      bgMask: fc.double({ min: -2, max: 5 }),
      bgBlur: fc.double({ min: -20, max: 200 }),
      bgSaturate: fc.double({ min: 0, max: 500 }),
      caretWidth: fc.double({ min: -10, max: 100 }),
      trailLength: fc.double({ min: -10, max: 200 }),
      trailStyle: fc.constantFrom(...TRAIL_STYLES),
      trailFollowTheme: fc.boolean(),
      revealStyle: fc.constantFrom(...REVEAL_STYLES),
      particles: fc.boolean(),
      custom: fc.record({
        name: fc.string({ maxLength: 60 }),
        bg: fc.oneof(fc.constant('#1C2433'), fc.constant('url(https://evil.test/x)')),
        fg: fc.constant('#D0D7E4'),
        accent: fc.oneof(fc.constant('#EACD61'), fc.constant('</style><script>1</script>')),
      }),
    });

    fc.assert(
      fc.property(looseStateArb, (raw) => {
        const state = normalizeLabState(raw);
        const palette = resolveActivePalette(state);
        const css = buildUserCss(state, palette);

        expect(containsUnsafeCss(css)).toBe(false);
        expect(css.startsWith(':root {')).toBe(true);
        expect(css.endsWith('}')).toBe(true);
        expect(css).toContain('--woodfish-code-gradient-angle:');
        expect(css).toContain('--woodfish-squircle-corners-scale:');
        expect(css).toContain('--woodfish-background-opacity:');
        expect(css).toContain('--woodfish-caret-trail-length:');
        expect(css).not.toContain('NaN');
        expect(css).not.toContain('Infinity');
        expect(css).not.toContain('--woodfish-typing-particles-count: 0');
        if (state.particles) {
          expect(css).toContain('--woodfish-typing-particles-count: 8;');
        } else {
          expect(css).not.toContain('--woodfish-typing-particles-count:');
        }
      }),
      { numRuns: 200 }
    );
  });

  it('generates all 7 host setup snippets without forbidden public-copy words', () => {
    const forbidden = /(?:作者|负责人|the owner|谁画的|谁挑的)/i;

    for (const lang of LANGS) {
      const copy = getCopy(lang);
      for (const value of Object.values(copy)) {
        if (typeof value === 'string') {
          expect(value).not.toMatch(forbidden);
        }
      }

      const state = normalizeLabState({ ...DEFAULT_LAB_STATE, lang });
      const palette = resolveActivePalette(state);
      const configs = getHostSetupConfigs(state, palette, lang);
      expect(configs.map((c) => c.id)).toEqual([...INSTALL_HOSTS]);
      for (const cfg of configs) {
        expect(cfg.snippet.trim().length).toBeGreaterThan(20);
        expect(cfg.summary).not.toMatch(forbidden);
        expect(cfg.snippet).not.toMatch(forbidden);
      }
    }
  });

  it('aligns typing-particles CSS output with theme-core effect manifest semantics', () => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const manifestPath = path.resolve(
      __dirname,
      '../../../../packages/effects/builtin/typing-particles/effect.json'
    );
    const manifest = normalizeEffectManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));

    const parseCssVars = (css: string): Map<string, string> => {
      const vars = new Map<string, string>();
      for (const match of css.matchAll(/(--woodfish-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
        vars.set(match[1], match[2].trim());
      }
      return vars;
    };

    const enabledState = normalizeLabState({ ...DEFAULT_LAB_STATE, particles: true });
    const enabledVars = parseCssVars(
      buildUserCss(enabledState, resolveActivePalette(enabledState))
    );
    expect(
      effectValuesFromCss('typing-particles', manifest, (name) => enabledVars.get(name) ?? '')
    ).toEqual({ count: 8 });

    const disabledState = normalizeLabState({ ...DEFAULT_LAB_STATE, particles: false });
    const disabledCss = buildUserCss(disabledState, resolveActivePalette(disabledState));
    const disabledVars = parseCssVars(disabledCss);
    expect(disabledVars.has('--woodfish-typing-particles-count')).toBe(false);
    expect(
      effectValuesFromCss('typing-particles', manifest, (name) => disabledVars.get(name) ?? '')
    ).toEqual({});
  });
});
