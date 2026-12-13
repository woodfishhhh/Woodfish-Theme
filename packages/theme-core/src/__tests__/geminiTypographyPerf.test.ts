import {
  DEFAULT_FONT_PRESET,
  DEFAULT_PERFORMANCE_MODE,
  FONT_PRESETS,
  FONT_PRESET_IDS,
  GEMINI_TYPOGRAPHY,
  PERFORMANCE_MODES,
  PERFORMANCE_MODE_SPECS,
  WOODFISH_PALETTES,
  detectGradientPreset,
  findGradientPreset,
  isGeminiPaletteSlug,
  normalizeFontPreset,
  normalizePerformanceMode,
  paletteContrast,
  resolveTypography,
  validatePalette,
} from '../index';

describe('Gemini palettes', () => {
  const dark = WOODFISH_PALETTES.find((p) => p.slug === 'gemini-dark');
  const light = WOODFISH_PALETTES.find((p) => p.slug === 'gemini-light');

  it('ships Gemini Dark and Gemini Light with accurate surface hierarchies and WCAG contrast', () => {
    expect(dark).toBeDefined();
    expect(light).toBeDefined();
    expect(dark?.type).toBe('dark');
    expect(light?.type).toBe('light');

    expect(dark?.ui).toMatchObject({
      bg: '#131314',
      bgAlt: '#1E1F20',
      bgWidget: '#282A2C',
      lineHighlight: '#25272A',
      accent: '#8AB4F8',
      accent2: '#C58AF9',
    });
    expect(light?.ui).toMatchObject({
      bg: '#FFFFFF',
      bgAlt: '#F0F4F9',
      bgDeep: '#E9EEF6',
      lineHighlight: '#E4ECF7',
      accent: '#0B57D0',
      accent2: '#7B42BC',
    });
    expect(dark!.ui.lineHighlight).not.toBe(dark!.ui.bgAlt);
    expect(light!.ui.lineHighlight).not.toBe(light!.ui.bgAlt);

    expect(validatePalette(dark!)).toEqual([]);
    expect(validatePalette(light!)).toEqual([]);
    expect(paletteContrast(dark!.ui.fg, dark!.ui.bg)).toBeGreaterThanOrEqual(12);
    expect(paletteContrast(light!.ui.fg, light!.ui.bg)).toBeGreaterThanOrEqual(12);
  });

  it('registers hand-tuned gradient presets for both Gemini palettes', () => {
    for (const palette of [dark!, light!]) {
      const preset = findGradientPreset(palette.slug);
      expect(preset).not.toBeNull();
      expect(detectGradientPreset(palette.ui.bg, palette.ui.fg)).toBe(preset);
    }
  });
});

describe('typography preset and theme linkage', () => {
  it('normalizes preset ids safely with auto as default', () => {
    expect(DEFAULT_FONT_PRESET).toBe('auto');
    for (const id of FONT_PRESET_IDS) expect(normalizeFontPreset(id)).toBe(id);
    for (const bad of [undefined, null, '', 'remote', 42, {}]) {
      expect(normalizeFontPreset(bad)).toBe('auto');
    }
  });

  it('links auto preset to Gemini palettes only and respects explicit overrides', () => {
    expect(isGeminiPaletteSlug('gemini-dark')).toBe(true);
    expect(isGeminiPaletteSlug('gemini-light')).toBe(true);
    expect(isGeminiPaletteSlug('dark')).toBe(false);

    expect(resolveTypography('auto', 'gemini-dark')).toBe(GEMINI_TYPOGRAPHY);
    expect(resolveTypography('auto', 'gemini-light')).toBe(GEMINI_TYPOGRAPHY);
    expect(resolveTypography('auto', 'dark')).toBeNull();
    expect(resolveTypography('auto', null)).toBeNull();

    expect(resolveTypography('gemini', 'dark')).toBe(GEMINI_TYPOGRAPHY);
    expect(resolveTypography('gemini', null)).toBe(GEMINI_TYPOGRAPHY);
    expect(resolveTypography('system', 'gemini-dark')).toBeNull();
    expect(resolveTypography('system', 'gemini-light')).toBeNull();
  });

  it('uses local progressive font fallbacks with zero external font URLs', () => {
    expect(GEMINI_TYPOGRAPHY.ui).toContain('Google Sans');
    expect(GEMINI_TYPOGRAPHY.ui).toContain('Inter');
    expect(GEMINI_TYPOGRAPHY.ui).toContain('HarmonyOS Sans SC');
    expect(GEMINI_TYPOGRAPHY.ui).toContain('PingFang SC');
    expect(GEMINI_TYPOGRAPHY.ui).toContain('Microsoft YaHei UI');
    expect(GEMINI_TYPOGRAPHY.mono).toContain('JetBrains Mono');
    expect(GEMINI_TYPOGRAPHY.mono).toContain('Consolas');
    for (const stack of [GEMINI_TYPOGRAPHY.ui, GEMINI_TYPOGRAPHY.mono]) {
      expect(stack).not.toMatch(/https?:|@import|url\(/i);
    }
    for (const spec of FONT_PRESETS) {
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.labelEn.length).toBeGreaterThan(0);
      expect(spec.description.length).toBeGreaterThan(0);
      expect(spec.descriptionEn.length).toBeGreaterThan(0);
    }
  });
});

describe('performance mode specs', () => {
  it('normalizes performance modes safely and provides bilingual descriptions', () => {
    expect(DEFAULT_PERFORMANCE_MODE).toBe('standard');
    for (const id of PERFORMANCE_MODES) expect(normalizePerformanceMode(id)).toBe(id);
    for (const bad of [undefined, null, 'turbo', 1]) {
      expect(normalizePerformanceMode(bad)).toBe('standard');
    }
    expect(PERFORMANCE_MODE_SPECS.map((s) => s.id)).toEqual([...PERFORMANCE_MODES]);
    for (const spec of PERFORMANCE_MODE_SPECS) {
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.labelEn.length).toBeGreaterThan(0);
      expect(spec.description.length).toBeGreaterThan(0);
      expect(spec.descriptionEn.length).toBeGreaterThan(0);
    }
  });
});
