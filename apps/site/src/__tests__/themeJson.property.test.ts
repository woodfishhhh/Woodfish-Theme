import fc from 'fast-check';
import { WOODFISH_PALETTES, containsUnsafeCss, isValidCssColor } from '@woodfish/theme-core';
import { DEFAULT_LAB_STATE, normalizeLabState } from '../state/labState';
import {
  MAX_THEME_JSON_LENGTH,
  SAMPLE_VSCODE_JSON_DARK_MODERN,
  SAMPLE_VSCODE_JSON_SOLARIZED,
  buildCustomPalette,
  computeThemeSummary,
  parseVscodeThemeJson,
  stripJsonc,
} from '../theme/themeJson';

const HEX_RE = /^#[0-9A-F]{6}$/;

describe('VS Code theme JSON/JSONC parser property & security invariants', () => {
  it('never throws, never pollutes Object.prototype, and always yields safe valid hex colors', () => {
    const adversarialInputs = fc.oneof(
      fc.string({ maxLength: 4000 }),
      fc.constant(
        '{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},"name":"<script>alert(1)</script>","colors":{"editor.background":"url(javascript:alert(1))","editor.foreground":"</style><script>x</script>"}}'
      ),
      fc.constant('{"colors":{"editor.background":"#123456",}, /* trailing comma & comment */}'),
      fc.constant('{'.repeat(500)),
      fc.constant(' '.repeat(MAX_THEME_JSON_LENGTH + 16))
    );

    fc.assert(
      fc.property(adversarialInputs, (raw) => {
        const res = parseVscodeThemeJson(raw);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
        expect(res.draft.name).not.toMatch(/[<>`]/);
        expect(res.draft.name.length).toBeLessThanOrEqual(48);

        const colors = [
          res.draft.bg,
          res.draft.fg,
          res.draft.accent,
          res.draft.keyword,
          res.draft.func,
          res.draft.string,
          res.draft.type,
          res.draft.comment,
        ];
        for (const hex of colors) {
          expect(HEX_RE.test(hex)).toBe(true);
          expect(isValidCssColor(hex)).toBe(true);
          expect(containsUnsafeCss(hex)).toBe(false);
        }

        const palette = buildCustomPalette(res.draft);
        for (const color of Object.values(palette.ui)) {
          expect(HEX_RE.test(color)).toBe(true);
          expect(containsUnsafeCss(color)).toBe(false);
        }
        for (const color of Object.values(palette.tokens)) {
          expect(HEX_RE.test(color)).toBe(true);
          expect(containsUnsafeCss(color)).toBe(false);
        }
        expect(palette.ansi).toHaveLength(16);
      }),
      { numRuns: 200 }
    );
  });

  it('extracts valid hex colors from generated JSONC with comments and trailing commas', () => {
    const hexArb = fc
      .tuple(
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 })
      )
      .map(([r, g, b]) =>
        `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`.toUpperCase()
      );

    fc.assert(
      fc.property(hexArb, hexArb, hexArb, hexArb, (bg, fg, kw, str) => {
        const jsonc = `{
          // Line comment with // nested markers
          "name": "Prop // Theme /* safe */",
          "colors": {
            "editor.background": "${bg}",
            "editor.foreground": "${fg}",
          },
          /* Block comment */
          "tokenColors": [
            { "scope": ["keyword.control"], "settings": { "foreground": "${kw}" } },
            { "scope": "string.quoted", "settings": { "foreground": "${str}" } },
          ],
        }`;
        const res = parseVscodeThemeJson(jsonc);
        expect(res.ok).toBe(true);
        expect(res.draft.bg).toBe(bg);
        expect(res.draft.fg).toBe(fg);
        expect(res.draft.keyword).toBe(kw);
        expect(res.draft.string).toBe(str);
      }),
      { numRuns: 100 }
    );
  });

  it('preserves comment-like sequences inside JSON string values', () => {
    const raw = '{"url":"https://example.com/*keep*/","a":1,}';
    const parsed = JSON.parse(stripJsonc(raw)) as { url: string; a: number };
    expect(parsed.url).toBe('https://example.com/*keep*/');
    expect(parsed.a).toBe(1);
  });

  it('replaces block comments with whitespace so adjacent tokens never merge', () => {
    const stripped = stripJsonc('{"x":1/*c*/2}');
    expect(stripped).toBe('{"x":1 2}');
    const res = parseVscodeThemeJson('{"colors":{"editor.background":"#112233"},"x":1/*c*/2}');
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('invalid-json');
  });

  it('rejects JSON containing only a name and zero valid color entries', () => {
    const res = parseVscodeThemeJson('{"name":"OnlyNameNoColors"}');
    expect(res.ok).toBe(false);
    expect(res.extractedCount).toBe(0);
    expect(res.errorCode).toBe('no-colors');
  });

  it('parses both built-in sample VS Code JSONC fixtures cleanly', () => {
    const darkRes = parseVscodeThemeJson(SAMPLE_VSCODE_JSON_DARK_MODERN);
    expect(darkRes.ok).toBe(true);
    expect(darkRes.draft.bg).toBe('#1F1F1F');
    expect(darkRes.draft.keyword).toBe('#C586C0');

    const lightRes = parseVscodeThemeJson(SAMPLE_VSCODE_JSON_SOLARIZED);
    expect(lightRes.ok).toBe(true);
    expect(lightRes.draft.bg).toBe('#FDF6E3');
    expect(buildCustomPalette(lightRes.draft).type).toBe('light');
  });

  it('computes real OKLCH metrics and WCAG contrast for all 15 built-in palettes', () => {
    expect(WOODFISH_PALETTES).toHaveLength(15);
    for (const palette of WOODFISH_PALETTES) {
      const summary = computeThemeSummary(
        normalizeLabState({ ...DEFAULT_LAB_STATE, theme: palette.slug })
      );
      expect(summary.palette.slug).toBe(palette.slug);
      expect(summary.fgContrast).toBeGreaterThanOrEqual(1);
      expect(summary.fgContrast).toBeLessThanOrEqual(21);
      expect(summary.tokenMetrics.length).toBeGreaterThanOrEqual(8);
      for (const metric of summary.tokenMetrics) {
        expect(metric.gradient.stops.length).toBeGreaterThanOrEqual(2);
        expect(metric.contrast).toBeGreaterThanOrEqual(1);
        expect(metric.contrast).toBeLessThanOrEqual(21);
      }
    }
  });
});
