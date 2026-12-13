import {
  RgbColor,
  WOODFISH_PALETTES,
  contrastRatio,
  linearToSrgb,
  normalizeEffectManifest,
  requireCssColor,
  srgbToLinear,
} from '@woodfish/theme-core';
import {
  BODY_TEXT_SELECTOR,
  CODE_ROOT_SELECTOR,
  CODE_TOKEN_SELECTOR,
  DEFAULT_DSH_PERSISTED_CONFIG,
  DEFAULT_DSH_SETTINGS,
  DSH_DEFAULT_BACKGROUND_ID,
  DSH_GRADIENT_BACKGROUND_ID,
  DSH_SELECTORS,
  DSH_STYLE_NAMES,
  SQUIRCLE_K,
  applyDshEffectOverrides,
  buildBackgroundCss,
  buildCodeCss,
  buildCornerCss,
  buildDshCss,
  buildPaletteCss,
  buildPaletteVariables,
  buildPerformanceCss,
  buildShikiVariables,
  buildTypographyCss,
  composeDshCoreView,
  dshPalettes,
  fromPersistedConfig,
  modeScope,
  normalizeBackgroundId,
  normalizeDshSettings,
  selectorOf,
  toPersistedConfig,
} from '../index';

/** Braces balance and no value was left unresolved. */
function expectWellFormed(css: string): void {
  expect(css.split('{').length).toBe(css.split('}').length);
  expect(css).not.toMatch(/undefined|NaN|null|\[object/);
}

describe('selectors', () => {
  const all = Object.values(DSH_SELECTORS).flatMap((group) => group.selectors);

  it('never hardcode hashed CSS-module classes', () => {
    for (const selector of all) {
      const classes = [...selector.matchAll(/\.([A-Za-z_-][\w-]*)/g)].map((match) => match[1]);
      expect({
        selector,
        classes: classes.filter((name) => !['shiki', 'line'].includes(name)),
      }).toEqual({ selector, classes: [] });
    }
  });

  it('are parseable and keep a description', () => {
    for (const [group, definition] of Object.entries(DSH_SELECTORS)) {
      expect(definition.selectors.length).toBeGreaterThan(0);
      expect(definition.description.length).toBeGreaterThan(0);
      expect(() => document.querySelectorAll(definition.selectors.join(', '))).not.toThrow();
      expect(selectorOf(group as keyof typeof DSH_SELECTORS)).toBe(definition.selectors.join(', '));
    }
  });

  it('cover both Shiki code blocks and file diffs', () => {
    expect(CODE_ROOT_SELECTOR).toContain('[data-code-block-content]');
    expect(CODE_ROOT_SELECTOR).toContain('[data-diff]');
    expect(CODE_TOKEN_SELECTOR).toContain('[data-code-block-content] pre.shiki .line > span');
    expect(CODE_TOKEN_SELECTOR).toContain('[data-diff-code] > span');
  });

  it('scope modes above dsh variable blocks', () => {
    expect(modeScope('dark')).toBe(':root:root body[data-ds-dark-theme]');
    expect(modeScope('light')).toBe(':root:root body:not([data-ds-dark-theme])');
  });
});

describe('settings and persistence', () => {
  const firstDark = WOODFISH_PALETTES.find((palette) => palette.type === 'dark')?.slug;
  const firstLight = WOODFISH_PALETTES.find((palette) => palette.type === 'light')?.slug;

  it('defaults to the first Woodfish palette of each mode and 《彩云》 background', () => {
    expect(DEFAULT_DSH_SETTINGS.palette).toEqual({ dark: firstDark, light: firstLight });
    expect(DEFAULT_DSH_SETTINGS.backgroundImage).toBe(DSH_DEFAULT_BACKGROUND_ID);
    expect(DEFAULT_DSH_SETTINGS.customCss).toEqual([]);
    expect(DEFAULT_DSH_SETTINGS.userCss).toBe('');
    expect(DEFAULT_DSH_SETTINGS.effects).toEqual({});
  });

  it('accepts every theme-core palette for its own mode', () => {
    for (const palette of WOODFISH_PALETTES) {
      const settings = normalizeDshSettings({ palette: { [palette.type]: palette.slug } });
      expect(settings.palette[palette.type]).toBe(palette.slug);
    }
    expect(dshPalettes('dark').length + dshPalettes('light').length).toBe(WOODFISH_PALETTES.length);
  });

  it('keeps null (dsh colors) and rejects wrong-mode or unknown slugs', () => {
    expect(normalizeDshSettings({ palette: { dark: null, light: null } }).palette).toEqual({
      dark: null,
      light: null,
    });
    expect(
      normalizeDshSettings({ palette: { dark: firstLight, light: 'no-such-theme' } }).palette
    ).toEqual({ dark: firstDark, light: firstLight });
    expect(normalizeDshSettings({ palette: { dark: 42 } }).palette.dark).toBe(firstDark);
  });

  it('validates background ids (caiyun, gradient, 16-hex uploaded id)', () => {
    expect(normalizeBackgroundId('caiyun')).toBe(DSH_DEFAULT_BACKGROUND_ID);
    expect(normalizeBackgroundId('gradient')).toBe(DSH_GRADIENT_BACKGROUND_ID);
    expect(normalizeBackgroundId('0123456789abcdef')).toBe('0123456789abcdef');
    expect(normalizeBackgroundId('../etc/passwd')).toBe(DSH_DEFAULT_BACKGROUND_ID);
    expect(normalizeBackgroundId(123)).toBe(DSH_DEFAULT_BACKGROUND_ID);
  });

  it('round-trips flat Host persisted config including per-effect parameter overrides', () => {
    const rich = normalizeDshSettings({
      palette: { dark: null, light: firstLight },
      backgroundImage: 'abcdef0123456789',
      customCss: ['body { opacity: 1; }'],
      userCss: ':root { --woodfish-caret-width: 8px; }',
      effects: {
        caret: { enabled: true, width: 10, blinking: 'smooth' },
        'squircle-corners': { enabled: true, scale: 2.1, shape: 'strong', scanHardcoded: false },
      },
    });
    const flat = toPersistedConfig(rich);
    expect(flat.paletteDark).toBe('');
    expect(flat.paletteLight).toBe(firstLight);
    expect(flat.backgroundImage).toBe('abcdef0123456789');
    expect(fromPersistedConfig(flat)).toEqual(rich);
    expect(
      fromPersistedConfig({ ...DEFAULT_DSH_PERSISTED_CONFIG, effectsJson: '{bad' }).effects
    ).toEqual({});
  });

  it('applies full per-effect parameter overrides (not just enabled) and clamps out-of-range values', () => {
    const manifest = normalizeEffectManifest({
      name: '光标',
      hosts: ['dsh'],
      params: {
        width: { type: 'number', default: 6, min: 1, max: 16 },
        blinking: {
          type: 'select',
          default: 'solid',
          options: [
            { value: 'solid', label: '不闪烁' },
            { value: 'smooth', label: '柔和' },
          ],
        },
      },
    });
    const base = [
      { id: 'caret', hash: 'a', manifest, values: { enabled: true, width: 6, blinking: 'solid' } },
    ];
    const applied = applyDshEffectOverrides(base, {
      caret: { enabled: false, width: 99, blinking: 'smooth', unknown: 1 },
    });
    expect(applied[0].values).toEqual({ enabled: false, width: 16, blinking: 'smooth' });
  });

  it('drops unsafe custom CSS and survives garbage input', () => {
    const settings = normalizeDshSettings({
      customCss: ['body { color: red; }', '@import url(https://evil.example/x.css);', 7],
    });
    expect(settings.customCss).toEqual(['body { color: red; }']);
    for (const input of [null, undefined, 'x', 3, [], { palette: 'dark', effects: [] }]) {
      expect(normalizeDshSettings(input)).toEqual(DEFAULT_DSH_SETTINGS);
    }
  });
});

describe('palette CSS', () => {
  it.each(WOODFISH_PALETTES.map((palette) => [palette.slug, palette] as const))(
    '%s maps onto full dsh tokens, onboarding/diff tokens and Shiki slots',
    (_slug, palette) => {
      const variables = buildPaletteVariables(palette);
      expect(variables['--dsw-alias-bg-base']).toBe(palette.ui.bg);
      expect(variables['--dsw-alias-label-primary']).toBe(palette.ui.fg);
      expect(variables['--dsw-alias-state-business-primary']).toBe(palette.ui.accent);
      expect(variables['--dsw-alias-settings-card-fill']).toBeDefined();
      expect(variables['--dsw-gradient-onboarding-bg']).toBeDefined();
      expect(variables['--dsw-alias-file-diff-hunk-bg']).toBeDefined();
      expect(Object.keys(variables).every((name) => name.startsWith('--'))).toBe(true);

      const shiki = buildShikiVariables(palette);
      expect(shiki['--shiki-token-keyword']).toBe(palette.tokens.keyword);
      expect(shiki['--shiki-token-string-expression']).toBe(palette.tokens.string);
      expect(shiki['--shiki-token-comment']).toBe(palette.tokens.comment);

      const css = buildPaletteCss({
        dark: palette.type === 'dark' ? palette.slug : null,
        light: palette.type === 'light' ? palette.slug : null,
      });
      expect(css).toContain(`${modeScope(palette.type)} {`);
      expect(css).toContain('::selection');
      expect(css).toContain('[data-shortcut-modal="settings"]');
      expect(css).not.toContain(modeScope(palette.type === 'dark' ? 'light' : 'dark'));
      expectWellFormed(css);
    }
  );

  it('mounts nothing when both modes keep dsh colors', () => {
    expect(buildPaletteCss({ dark: null, light: null })).toBe('');
  });

  it('keeps floating hovercard, toast and dimmed label tokens within WCAG contrast across all 15 palettes', () => {
    const evalCssColor = (value: string): RgbColor => {
      const match =
        /^color-mix\(in oklab,\s*(#[0-9a-fA-F]{6})\s+(\d+(?:\.\d+)?)%,\s*(#[0-9a-fA-F]{6})\)$/.exec(
          value.trim()
        );
      if (!match) {
        return requireCssColor(value);
      }
      const toLab = (c: RgbColor): [number, number, number] => {
        const r = srgbToLinear(c.r);
        const g = srgbToLinear(c.g);
        const b = srgbToLinear(c.b);
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [
          0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
          1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
          0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        ];
      };
      const [l1, a1, b1] = toLab(requireCssColor(match[1]));
      const [l2, a2, b2] = toLab(requireCssColor(match[3]));
      const p = Number(match[2]) / 100;
      const L = l1 * p + l2 * (1 - p);
      const a = a1 * p + a2 * (1 - p);
      const b = b1 * p + b2 * (1 - p);
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
      const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
      const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
      return {
        r: linearToSrgb(clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
        g: linearToSrgb(clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
        b: linearToSrgb(clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
      };
    };

    for (const palette of WOODFISH_PALETTES) {
      const vars = buildPaletteVariables(palette);
      const floating = evalCssColor(vars['--dsw-alias-hovercard-bg']);
      const baseBg = evalCssColor(vars['--dsw-alias-bg-base']);
      for (const token of [
        '--dsw-alias-toast-label',
        '--dsw-alias-toast-action',
        '--dsw-alias-hovercard-label-primary',
        '--dsw-alias-hovercard-label-secondary',
        '--dsw-alias-hovercard-state-done',
        '--dsw-alias-hovercard-state-error',
      ]) {
        expect(contrastRatio(evalCssColor(vars[token]), floating)).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrastRatio(evalCssColor(vars['--dsw-alias-hovercard-label-tertiary']), floating)
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(evalCssColor(vars['--dsw-alias-label-dimmed']), baseBg)
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(
          evalCssColor(vars['--woodfish-dsh-on-error']),
          evalCssColor(vars['--dsw-alias-state-error-primary'])
        )
      ).toBeGreaterThanOrEqual(4.5);
    }

    // Light original palette state pills (.wf-param-override / success badge) must clear 4.5:1.
    const woodfishLight = WOODFISH_PALETTES.find((palette) => palette.slug === 'light')!;
    const lightVars = buildPaletteVariables(woodfishLight);
    expect(
      contrastRatio(
        evalCssColor(lightVars['--dsw-alias-state-warn-label']),
        evalCssColor(lightVars['--dsw-alias-state-warn-tertiary'])
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        evalCssColor(lightVars['--dsw-alias-state-success-primary']),
        evalCssColor(lightVars['--dsw-alias-state-success-tertiary'])
      )
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('core CSS', () => {
  const view = composeDshCoreView(DEFAULT_DSH_SETTINGS, {
    'squircle-corners': { enabled: true, scale: 1.9, shape: 'strong', scanHardcoded: true },
    'code-gradient': { enabled: true, angle: 45, glow: true, glowIntensity: 1 },
    background: { enabled: true, opacity: 0.2 },
  });

  it('builds one well-formed sheet per core feature', () => {
    const css = buildDshCss(view);
    expect(Object.keys(css)).toEqual([...DSH_STYLE_NAMES]);
    for (const name of DSH_STYLE_NAMES.filter((style) => style !== 'custom')) {
      expect(css[name].length).toBeGreaterThan(0);
      expectWellFormed(css[name]);
    }
  });

  it('turns core features off when their effect is off or missing', () => {
    const off = composeDshCoreView(DEFAULT_DSH_SETTINGS, {});
    expect(off.squircleCorners.enabled).toBe(false);
    expect(buildDshCss(off).corners).toBe('');
    expect(off.codeGradient.enabled).toBe(false);
    expect(off.codeGlow.enabled).toBe(false);
    expect(buildCodeCss(off)).toBe('');
    expect(buildBackgroundCss(off)).toBe('');
  });

  it('paints tokens inside both code blocks and file diffs with a light-mode glow', () => {
    const css = buildCodeCss(view);
    expect(css).toContain('[data-code-block-content] [data-woodfish-overlay-token="true"]');
    expect(css).toContain('[data-diff] [data-woodfish-overlay-token="true"]');
    expect(css).toContain('body:not([data-ds-dark-theme])');
    const glowOnly = buildCodeCss({
      ...view,
      codeGradient: { ...view.codeGradient, enabled: false },
    });
    expect(glowOnly).not.toContain('background-clip');
  });

  it('lays the background under the window, supports gradient mode, avoids live backdrop-filter and mask-image seams', () => {
    const css = buildBackgroundCss(view);
    expect(css).toContain('--woodfish-dsh-surface: var(--dsw-alias-bg-base);');
    expect(css).toContain('body::before {');
    expect(css).toContain(`${selectorOf('sidebar')} {`);
    expect(css).toContain(`${selectorOf('composer')} {`);
    expect(css).toContain('background-attachment: scroll !important;');
    expect(css).not.toContain('background-attachment: fixed');
    expect(css).not.toContain('backdrop-filter');
    expect(css).not.toContain('mask-image');
    expect(css).toContain(
      'background: color-mix(in oklab, var(--woodfish-dsh-surface) 92%, transparent) !important;'
    );
    expect(css).toContain(
      'background: linear-gradient(to bottom, transparent, color-mix(in oklab, var(--woodfish-dsh-surface) 92%, transparent) 36px) !important;'
    );
    // Sticky bands and composerSeat::before must not draw unblurred full-image scroll copies.
    const seatBefore = css.slice(css.indexOf(`${selectorOf('composerSeat')}::before {`));
    expect(seatBefore.slice(0, seatBefore.indexOf('}'))).not.toContain(
      '--woodfish-background-image'
    );
    const stickyStart = css.indexOf(':has(> [data-code-block-banner])');
    expect(css.slice(stickyStart, css.indexOf('}', stickyStart))).not.toContain(
      '--woodfish-background-image'
    );
    expect(css.startsWith('@media not (prefers-reduced-transparency: reduce)')).toBe(true);

    const gradientView = composeDshCoreView(
      normalizeDshSettings({ backgroundImage: DSH_GRADIENT_BACKGROUND_ID }),
      { background: { enabled: true } }
    );
    expect(buildBackgroundCss(gradientView)).toContain('linear-gradient(180deg,');
  });

  it('parameterizes continuous corners (scale and curvature shape) while preserving circles and pills', () => {
    const defaultCss = buildCornerCss();
    expect(defaultCss.startsWith('@supports (corner-shape: squircle) {')).toBe(true);
    expect(defaultCss).toContain(`--squircle-k: ${SQUIRCLE_K};`);
    expect(defaultCss).toContain('--dsw-corner-shape: squircle;');
    expect(defaultCss).toContain('[role="switch"]');
    expect(defaultCss).not.toContain('--dsw-radius-xs:');
    expectWellFormed(defaultCss);

    const customCss = buildCornerCss({ scale: 2.1, shape: 'strong' });
    expect(customCss).toContain('--squircle-k: 2.1;');
    expect(customCss).toContain('--squircle-shape: superellipse(2.4);');
    expect(customCss).toContain('--dsw-corner-shape: superellipse(2.4);');
    expectWellFormed(customCss);
  });

  it('paints reply text while it streams and after', () => {
    expect(BODY_TEXT_SELECTOR).toContain('[data-chat-flow-kind="assistant-step"] p');
  });

  it('persists fontPreset and performanceMode and preserves squircle corners in performance mode', () => {
    const configured = normalizeDshSettings({
      palette: { dark: 'gemini-dark', light: 'gemini-light' },
      fontPreset: 'auto',
      performanceMode: 'performance',
    });
    const roundTrip = fromPersistedConfig(toPersistedConfig(configured));
    expect(roundTrip.fontPreset).toBe('auto');
    expect(roundTrip.performanceMode).toBe('performance');

    const typo = buildTypographyCss('auto', configured.palette);
    expect(typo).toContain('--ds-font-family:');
    expect(typo).toContain('Google Sans');
    expect(typo).not.toMatch(/https?:|@import/i);

    const perfView = composeDshCoreView(configured, {
      'squircle-corners': { enabled: true, scale: 1.78, shape: 'squircle', scanHardcoded: true },
      'code-gradient': { enabled: true, angle: 45, glow: true, glowIntensity: 1 },
      background: { enabled: true, opacity: 0.2 },
    });
    expect(perfView.squircleCorners.enabled).toBe(true);
    expect(perfView.background.enabled).toBe(false);
    expect(perfView.codeGlow.enabled).toBe(false);
    const perfCss = buildPerformanceCss('performance');
    expect(perfCss).toContain(':root[data-woodfish-perf="performance"]');
    expect(perfCss).toContain('box-shadow: none !important;');
    expect(buildPerformanceCss('standard')).toBe('');

    // CSS containment invariant: scroll containers and session rows must never become fixed containing blocks.
    const combinedDshCss = [...Object.values(buildDshCss(perfView)), perfCss].join('\n');
    expect(combinedDshCss).not.toMatch(/\bcontain\s*:[^;{}]*\b(?:layout|paint|strict|content)\b/i);
  });
});
