import {
  MIN_UI_SUBTLE_CONTRAST,
  MIN_UI_TEXT_CONTRAST,
  ORIGINAL_PALETTES,
  PORTED_PALETTES,
  WOODFISH_PALETTES,
  WoodfishPalette,
  isValidCssColor,
  paletteContrast,
  paletteHueDistance,
  validatePalette,
} from '../index';

describe('original palettes', () => {
  it('ships Light, Black, Neon, Gemini Dark and Gemini Light with unique slugs', () => {
    expect(ORIGINAL_PALETTES.map((palette) => palette.label)).toEqual([
      'Woodfish Light',
      'Woodfish Black',
      'Woodfish Neon',
      'Woodfish Gemini Dark',
      'Woodfish Gemini Light',
    ]);
    expect(new Set(ORIGINAL_PALETTES.map((palette) => palette.slug)).size).toBe(5);
  });

  it('passes every readability rule', () => {
    for (const palette of ORIGINAL_PALETTES) {
      expect(validatePalette(palette)).toEqual([]);
    }
  });

  it('uses only valid colors and 16 ANSI entries', () => {
    for (const palette of ORIGINAL_PALETTES) {
      const colors = [...Object.values(palette.ui), ...Object.values(palette.tokens)];
      expect(colors.every(isValidCssColor)).toBe(true);
      expect(palette.ansi).toHaveLength(16);
    }
  });
});

describe('ported palettes', () => {
  it('carries Woodfish Dark, Dracula and the popular themes over from the VS Code themes', () => {
    expect(PORTED_PALETTES.map((palette) => [palette.slug, palette.label, palette.type])).toEqual([
      ['dark', 'Woodfish Dark', 'dark'],
      ['dracula', 'Woodfish Dracula', 'dark'],
      ['onedark', 'Woodfish One Dark Pro', 'dark'],
      ['tokyonight', 'Woodfish Tokyo Night', 'dark'],
      ['catppuccin-mocha', 'Woodfish Catppuccin Mocha', 'dark'],
      ['catppuccin-latte', 'Woodfish Catppuccin Latte', 'light'],
      ['nord', 'Woodfish Nord', 'dark'],
      ['github-dark', 'Woodfish GitHub Dark', 'dark'],
      ['github-light', 'Woodfish GitHub Light', 'light'],
      ['nightowl', 'Woodfish Night Owl', 'dark'],
      ['ayu-mirage', 'Woodfish Ayu Mirage', 'dark'],
      ['gruvbox-dark', 'Woodfish Gruvbox Dark', 'dark'],
    ]);
    const dracula = PORTED_PALETTES[1];
    // The official Dracula colors, read from the shipped theme file.
    expect(dracula.ui.bg).toBe('#282A36');
    expect(dracula.tokens.keyword).toBe('#FF79C6');
    expect(dracula.tokens.string).toBe('#F1FA8C');
    expect(dracula.tokens.comment).toBe('#6272A4');
    // Read from the shipped JSONC files (comments and trailing commas) the way VS Code does.
    const tokyo = PORTED_PALETTES.find((palette) => palette.slug === 'tokyonight');
    expect(tokyo?.ui.bg).toBe('#1A1B26');
    const nord = PORTED_PALETTES.find((palette) => palette.slug === 'nord');
    expect(nord?.tokens.function).toBe('#88C0D0');
  });

  it('uses opaque colors where hosts need them and 16 ANSI entries', () => {
    const opaque = /^#[0-9A-F]{6}$/;
    for (const palette of PORTED_PALETTES) {
      const { ui } = palette;
      for (const color of [
        ui.bg,
        ui.bgDeep,
        ui.bgWidget,
        ui.fg,
        ui.accent,
        ui.accent2,
        ui.success,
        ui.error,
      ]) {
        expect(color).toMatch(opaque);
      }
      expect(Object.values(palette.tokens).every((color) => opaque.test(color))).toBe(true);
      expect(palette.ansi.every((color) => opaque.test(color))).toBe(true);
      expect(palette.ansi).toHaveLength(16);
      // Elevated surfaces sit above the editor: lighter in dark themes, white in light ones.
      if (palette.type === 'dark') {
        expect(paletteContrast(ui.bgWidget, '#000000')).toBeGreaterThan(
          paletteContrast(ui.bg, '#000000')
        );
      } else {
        expect(ui.bgWidget).toBe('#FFFFFF');
      }
    }
  });

  it('guarantees WCAG text contrast on derived UI text levels across all palettes', () => {
    for (const palette of WOODFISH_PALETTES) {
      const { ui } = palette;
      for (const surface of [ui.bg, ui.bgAlt, ui.bgDeep, ui.bgWidget]) {
        expect(paletteContrast(ui.fg, surface)).toBeGreaterThanOrEqual(MIN_UI_TEXT_CONTRAST);
        expect(paletteContrast(ui.fgMuted, surface)).toBeGreaterThanOrEqual(MIN_UI_TEXT_CONTRAST);
        expect(paletteContrast(ui.fgSubtle, surface)).toBeGreaterThanOrEqual(
          MIN_UI_SUBTLE_CONTRAST
        );
      }
      expect(paletteContrast(ui.accentFg, ui.accent)).toBeGreaterThanOrEqual(MIN_UI_TEXT_CONTRAST);
    }
  });

  it('lists every palette once', () => {
    const slugs = WOODFISH_PALETTES.map((palette) => palette.slug);
    expect(slugs).toEqual([
      'dark',
      'dracula',
      'light',
      'black',
      'neon',
      'gemini-dark',
      'gemini-light',
      'onedark',
      'tokyonight',
      'catppuccin-mocha',
      'catppuccin-latte',
      'nord',
      'github-dark',
      'github-light',
      'nightowl',
      'ayu-mirage',
      'gruvbox-dark',
    ]);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe('validatePalette', () => {
  const base = ORIGINAL_PALETTES[1];

  function withTokens(tokens: Partial<WoodfishPalette['tokens']>): WoodfishPalette {
    return { ...base, tokens: { ...base.tokens, ...tokens } };
  }

  function withUi(ui: Partial<WoodfishPalette['ui']>): WoodfishPalette {
    return { ...base, ui: { ...base.ui, ...ui } };
  }

  it('reports tokens without enough contrast', () => {
    const problems = validatePalette(withTokens({ string: '#111111' }));
    expect(problems.some((problem) => problem.startsWith('string #111111 contrast'))).toBe(true);
  });

  it('reports low-contrast UI text, subtle, diagnostic, button, overlay and ANSI colors', () => {
    expect(
      validatePalette(withUi({ fgMuted: '#222222' })).some((p) => p.startsWith('ui.fgMuted/bg'))
    ).toBe(true);
    expect(
      validatePalette(withUi({ fgSubtle: '#222222' })).some((p) => p.startsWith('ui.fgSubtle/bg'))
    ).toBe(true);
    expect(
      validatePalette(withUi({ accentFg: '#FFFFFF' })).some((p) =>
        p.startsWith('ui.accentFg/accent')
      )
    ).toBe(true);
    expect(
      validatePalette(withUi({ error: '#330000' })).some((p) => p.startsWith('ui.error/bg'))
    ).toBe(true);
    expect(
      validatePalette(withUi({ selection: '#CCCCCC' })).some((p) => p.startsWith('ui.fg/selection'))
    ).toBe(true);
    const ansiBad = [...base.ansi];
    ansiBad[8] = '#181818';
    expect(
      validatePalette({ ...base, ansi: ansiBad }).some((p) => p.startsWith('ansi[8]/bgAlt'))
    ).toBe(true);
  });

  it('reports keyword and variable hues that are too close', () => {
    const problems = validatePalette(withTokens({ keyword: '#EA618E', variable: '#F07AA0' }));
    expect(problems.some((problem) => problem.startsWith('keyword/variable hue distance'))).toBe(
      true
    );
  });

  it('measures contrast and hue distance on palette strings', () => {
    expect(paletteContrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(paletteHueDistance('#FF0000', '#FF0000')).toBe(0);
  });
});
