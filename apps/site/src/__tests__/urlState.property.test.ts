import fc from 'fast-check';
import {
  BACKGROUND_RANGES,
  GLOW_RANGES,
  TEXT_GRADIENT_RANGES,
  WOODFISH_PALETTES,
} from '@woodfish/theme-core';
import {
  SQUIRCLE_MAX_SCALE,
  SQUIRCLE_MIN_SCALE,
  SQUIRCLE_SHAPES,
} from '@woodfish/renderer-runtime';
import {
  CARET_WIDTH_RANGE,
  COMPARE_MODES,
  HOST_IDS,
  LANGS,
  LabState,
  REVEAL_STYLES,
  TRAIL_LENGTH_RANGE,
  TRAIL_STYLES,
  VALID_PALETTE_SLUGS,
  normalizeLabState,
} from '../state/labState';
import { MAX_URL_SEARCH_LENGTH, decodeUrlState, encodeUrlState } from '../state/urlState';

const HEX_COLOR_RE = /^#[0-9A-F]{6}$/;

const hexColorArb = fc
  .tuple(
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 })
  )
  .map(([r, g, b]) =>
    `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`.toUpperCase()
  );

const safeNameArb = fc.stringMatching(/^[A-Za-z0-9 _-]{1,24}$/).filter((s) => s.trim().length > 0);

const themeSlugArb = fc.constantFrom(...WOODFISH_PALETTES.map((p) => p.slug), 'custom');

const labStateArb: fc.Arbitrary<LabState> = fc
  .record({
    theme: themeSlugArb,
    host: fc.constantFrom(...HOST_IDS),
    lang: fc.constantFrom(...LANGS),
    compare: fc.constantFrom(...COMPARE_MODES),
    embed: fc.boolean(),
    gradient: fc.boolean(),
    glow: fc.boolean(),
    glowIntensity: fc.double({
      min: GLOW_RANGES.intensity.minimum,
      max: GLOW_RANGES.intensity.maximum,
      noNaN: true,
    }),
    angle: fc.integer({
      min: TEXT_GRADIENT_RANGES.angle.minimum,
      max: TEXT_GRADIENT_RANGES.angle.maximum,
    }),
    hueShift: fc.integer({
      min: TEXT_GRADIENT_RANGES.hueShift.minimum,
      max: TEXT_GRADIENT_RANGES.hueShift.maximum,
    }),
    lightnessDelta: fc.double({
      min: TEXT_GRADIENT_RANGES.lightnessDelta.minimum,
      max: TEXT_GRADIENT_RANGES.lightnessDelta.maximum,
      noNaN: true,
    }),
    neutralChroma: fc.double({
      min: TEXT_GRADIENT_RANGES.neutralChroma.minimum,
      max: TEXT_GRADIENT_RANGES.neutralChroma.maximum,
      noNaN: true,
    }),
    squircle: fc.boolean(),
    squircleScale: fc.double({
      min: SQUIRCLE_MIN_SCALE,
      max: SQUIRCLE_MAX_SCALE,
      noNaN: true,
    }),
    squircleShape: fc.constantFrom(...SQUIRCLE_SHAPES),
    bg: fc.boolean(),
    bgOpacity: fc.double({
      min: BACKGROUND_RANGES.opacity.minimum,
      max: BACKGROUND_RANGES.opacity.maximum,
      noNaN: true,
    }),
    bgMask: fc.double({
      min: BACKGROUND_RANGES.mask.minimum,
      max: BACKGROUND_RANGES.mask.maximum,
      noNaN: true,
    }),
    bgBlur: fc.integer({
      min: BACKGROUND_RANGES.blur.minimum,
      max: BACKGROUND_RANGES.blur.maximum,
    }),
    bgSaturate: fc.integer({
      min: BACKGROUND_RANGES.saturate.minimum,
      max: BACKGROUND_RANGES.saturate.maximum,
    }),
    caretWidth: fc.integer({
      min: CARET_WIDTH_RANGE.minimum,
      max: CARET_WIDTH_RANGE.maximum,
    }),
    trailLength: fc.integer({
      min: TRAIL_LENGTH_RANGE.minimum,
      max: TRAIL_LENGTH_RANGE.maximum,
    }),
    trailStyle: fc.constantFrom(...TRAIL_STYLES),
    trailFollowTheme: fc.boolean(),
    revealStyle: fc.constantFrom(...REVEAL_STYLES),
    particles: fc.boolean(),
    custom: fc.record({
      name: safeNameArb,
      bg: hexColorArb,
      fg: hexColorArb,
      accent: hexColorArb,
      keyword: hexColorArb,
      func: hexColorArb,
      string: hexColorArb,
      type: hexColorArb,
      comment: hexColorArb,
    }),
  })
  .map((raw) => normalizeLabState(raw));

function assertBoundedState(state: LabState): void {
  expect(state.theme === 'custom' || VALID_PALETTE_SLUGS.has(state.theme)).toBe(true);
  expect(HOST_IDS).toContain(state.host);
  expect(LANGS).toContain(state.lang);
  expect(COMPARE_MODES).toContain(state.compare);
  expect(Number.isFinite(state.glowIntensity)).toBe(true);
  expect(state.glowIntensity).toBeGreaterThanOrEqual(GLOW_RANGES.intensity.minimum);
  expect(state.glowIntensity).toBeLessThanOrEqual(GLOW_RANGES.intensity.maximum);
  expect(state.angle).toBeGreaterThanOrEqual(TEXT_GRADIENT_RANGES.angle.minimum);
  expect(state.angle).toBeLessThanOrEqual(TEXT_GRADIENT_RANGES.angle.maximum);
  expect(state.hueShift).toBeGreaterThanOrEqual(TEXT_GRADIENT_RANGES.hueShift.minimum);
  expect(state.hueShift).toBeLessThanOrEqual(TEXT_GRADIENT_RANGES.hueShift.maximum);
  expect(state.lightnessDelta).toBeGreaterThanOrEqual(TEXT_GRADIENT_RANGES.lightnessDelta.minimum);
  expect(state.lightnessDelta).toBeLessThanOrEqual(TEXT_GRADIENT_RANGES.lightnessDelta.maximum);
  expect(state.neutralChroma).toBeGreaterThanOrEqual(TEXT_GRADIENT_RANGES.neutralChroma.minimum);
  expect(state.neutralChroma).toBeLessThanOrEqual(TEXT_GRADIENT_RANGES.neutralChroma.maximum);
  expect(state.squircleScale).toBeGreaterThanOrEqual(SQUIRCLE_MIN_SCALE);
  expect(state.squircleScale).toBeLessThanOrEqual(SQUIRCLE_MAX_SCALE);
  expect(SQUIRCLE_SHAPES).toContain(state.squircleShape);
  expect(state.bgOpacity).toBeGreaterThanOrEqual(BACKGROUND_RANGES.opacity.minimum);
  expect(state.bgOpacity).toBeLessThanOrEqual(BACKGROUND_RANGES.opacity.maximum);
  expect(state.bgMask).toBeGreaterThanOrEqual(BACKGROUND_RANGES.mask.minimum);
  expect(state.bgMask).toBeLessThanOrEqual(BACKGROUND_RANGES.mask.maximum);
  expect(state.bgBlur).toBeGreaterThanOrEqual(BACKGROUND_RANGES.blur.minimum);
  expect(state.bgBlur).toBeLessThanOrEqual(BACKGROUND_RANGES.blur.maximum);
  expect(state.caretWidth).toBeGreaterThanOrEqual(CARET_WIDTH_RANGE.minimum);
  expect(state.caretWidth).toBeLessThanOrEqual(CARET_WIDTH_RANGE.maximum);
  expect(state.trailLength).toBeGreaterThanOrEqual(TRAIL_LENGTH_RANGE.minimum);
  expect(state.trailLength).toBeLessThanOrEqual(TRAIL_LENGTH_RANGE.maximum);
  expect(HEX_COLOR_RE.test(state.custom.bg)).toBe(true);
  expect(HEX_COLOR_RE.test(state.custom.fg)).toBe(true);
  expect(HEX_COLOR_RE.test(state.custom.accent)).toBe(true);
}

describe('URL state codec property tests', () => {
  it('round-trips arbitrary normalized LabState values deterministically', () => {
    fc.assert(
      fc.property(labStateArb, (state) => {
        const encoded = encodeUrlState(state);
        expect(encoded.length).toBeLessThanOrEqual(MAX_URL_SEARCH_LENGTH);
        const decoded = decodeUrlState(`?${encoded}`);
        assertBoundedState(decoded);

        // Non-custom states omit custom draft colors from URLs to stay compact.
        const expected =
          state.theme === 'custom' ? state : normalizeLabState({ ...state, custom: undefined });
        expect(decoded).toEqual(expected);
      }),
      { numRuns: 200 }
    );
  });

  it('never throws and always returns bounded valid state for arbitrary or adversarial queries', () => {
    const adversarialArb = fc.oneof(
      fc.string({ maxLength: 6000 }),
      fc.constant(
        '?theme=__proto__&host=invalid&glowIntensity=NaN&angle=Infinity&squircleScale=-999&bgBlur=1e30&caretWidth=0&cBg=javascript:alert(1)'
      ),
      fc.constant(`?theme=woodfish-dark&junk=${'a'.repeat(12000)}`),
      fc.constant('?theme=constructor&embed=1&squircle=0&glow=0&bg=0')
    );

    fc.assert(
      fc.property(adversarialArb, (rawQuery) => {
        const decoded = decodeUrlState(rawQuery);
        assertBoundedState(decoded);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      }),
      { numRuns: 200 }
    );
  });

  it('accepts both woodfish-prefixed and short theme slugs plus embed=1', () => {
    const prefixed = decodeUrlState('?theme=woodfish-dracula&host=codex&glow=1&squircle=1&embed=1');
    const short = decodeUrlState('?theme=dracula&host=codex&glow=1&squircle=1&embed=1');
    expect(prefixed).toEqual(short);
    expect(prefixed.theme).toBe('dracula');
    expect(prefixed.host).toBe('codex');
    expect(prefixed.embed).toBe(true);
  });
});
