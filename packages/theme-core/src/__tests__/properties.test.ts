import {
  DEFAULT_TEXT_GRADIENT,
  GRADIENT_PRESETS,
  ORIGINAL_PALETTES,
  TokenGradientOptions,
  WOODFISH_PALETTES,
  clamp,
  containsUnsafeCss,
  contrastRatio,
  deriveTokenGradient,
  effectCssVariables,
  effectValuesFromCss,
  findGradientPreset,
  formatRgba,
  gamutCusp,
  gamutMapOklch,
  hueDistance,
  isInSrgbGamut,
  isValidCssColor,
  maxChromaInGamut,
  normalizeEffectManifest,
  normalizeEffectValues,
  normalizeHue,
  offsetLightness,
  oklchToRgb,
  parseCssColor,
  readBackgroundImageInfo,
  rgbToOklch,
  sanitizeCustomCssRules,
  validatePalette,
  withHexAlpha,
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

function referenceMaxChroma(l: number, h: number): number {
  if (!(l > 0 && l < 1) || !Number.isFinite(h)) return 0;
  let lo = 0;
  let hi = 0.5;
  while (isInSrgbGamut(oklchToRgb({ l, c: hi, h }))) hi *= 2;
  for (let i = 0; i < 65; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (isInSrgbGamut(oklchToRgb({ l, c: mid, h }))) lo = mid;
    else hi = mid;
  }
  return lo;
}

describe('OKLCH & sRGB mathematical properties', () => {
  it('round-trips 8-bit sRGB triples through OKLCH with <= 1 quantization error', () => {
    const rng = makeRng(0x20261207);
    // Exhaustive cube corners/edges + 4000 deterministic random RGB triples
    const samples: Array<[number, number, number]> = [];
    for (const r of [0, 1, 127, 128, 254, 255]) {
      for (const g of [0, 1, 127, 128, 254, 255]) {
        for (const b of [0, 1, 127, 128, 254, 255]) {
          samples.push([r, g, b]);
        }
      }
    }
    for (let i = 0; i < 4000; i += 1) {
      samples.push([Math.floor(rng() * 256), Math.floor(rng() * 256), Math.floor(rng() * 256)]);
    }
    for (const [r, g, b] of samples) {
      const lch = rgbToOklch({ r, g, b });
      expect(Number.isFinite(lch.l)).toBe(true);
      expect(Number.isFinite(lch.c)).toBe(true);
      expect(Number.isFinite(lch.h)).toBe(true);
      const back = oklchToRgb(lch);
      expect(Math.abs(Math.round(clamp(back.r, 0, 255)) - r)).toBeLessThanOrEqual(1);
      expect(Math.abs(Math.round(clamp(back.g, 0, 255)) - g)).toBeLessThanOrEqual(1);
      expect(Math.abs(Math.round(clamp(back.b, 0, 255)) - b)).toBeLessThanOrEqual(1);
    }
  });

  it('guarantees sRGB closure and < 1e-9 accuracy for maxChromaInGamut across extreme L and hues', () => {
    const rng = makeRng(0x51a7b3);
    // Explicit regression for L -> 1 floating-point ULP overshoot (CE-2)
    const extremeL = 0.9999999980272101;
    const extremeC = maxChromaInGamut(extremeL, 65);
    expect(isInSrgbGamut(oklchToRgb({ l: extremeL, c: extremeC, h: 65 }))).toBe(true);

    // Non-finite and out-of-range lightness/hue always yield 0
    for (const badL of [-1, -0, 0, 1, 1.0001, Number.NaN, Number.POSITIVE_INFINITY, -Infinity]) {
      expect(maxChromaInGamut(badL, 120)).toBe(0);
    }
    for (const badH of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(maxChromaInGamut(0.5, badH)).toBe(0);
    }

    let maxErrOutsideConcavity = 0;
    for (let i = 0; i < 4000; i += 1) {
      const h = (rng() - 0.5) * 1440;
      const l =
        i % 8 === 0
          ? 1 - 10 ** -(1 + rng() * 14)
          : i % 8 === 1
            ? 10 ** -(1 + rng() * 14)
            : rng() * 0.99998 + 0.00001;
      const c = maxChromaInGamut(l, h);
      expect(Number.isFinite(c)).toBe(true);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(isInSrgbGamut(oklchToRgb({ l, c, h }))).toBe(true);

      const nh = normalizeHue(h);
      if (nh < 264.04 || nh > 264.22) {
        const ref = referenceMaxChroma(l, h);
        const err = Math.abs(c - ref);
        if (err > maxErrOutsideConcavity) maxErrOutsideConcavity = err;
      }
    }
    expect(maxErrOutsideConcavity).toBeLessThan(1e-9);
  });

  it('witnesses the exact blue-corner non-convexity counterexample to naive star-convexity', () => {
    // At h = 264.137 deg, L = 0.4460914506005589, the sRGB R=0 cubic dips negative then re-enters.
    const l = 0.4460914506005589;
    const h = 264.137;
    const outer = oklchToRgb({ l, c: 0.305, h });
    const innerGap = oklchToRgb({ l, c: 0.285, h });
    expect(isInSrgbGamut(outer)).toBe(true);
    expect(isInSrgbGamut(innerGap)).toBe(false);
    expect(innerGap.r).toBeLessThan(0);
  });

  it('keeps gamutCusp exact-hue in-gamut (no 0.5 deg quantization overshoot) and cache-isolated', () => {
    // Explicit regression for blue-violet cusp slope overshoot at h = 263.76 deg (CE-1)
    for (const h of [263.76, 264.05, 264.052, 264.137, 0.03, 1e-12, -1e-16, -0, 360, 720.25]) {
      const cusp = gamutCusp(h);
      expect(cusp.h).toBe(normalizeHue(h));
      expect(isInSrgbGamut(oklchToRgb({ l: cusp.l, c: cusp.c, h }))).toBe(true);
      expect(cusp.c).toBeLessThanOrEqual(maxChromaInGamut(cusp.l, h) + 1e-12);
    }

    // Dense sweep across the steep blue corner + 1500 random hues (> 512 cache limit)
    const rng = makeRng(0xc05e);
    for (let i = 0; i <= 200; i += 1) {
      const h = 263 + i * 0.01;
      const cusp = gamutCusp(h);
      expect(isInSrgbGamut(oklchToRgb({ l: cusp.l, c: cusp.c, h }))).toBe(true);
    }
    for (let i = 0; i < 1500; i += 1) {
      const h = i % 2 === 0 ? rng() * 360 : (rng() - 0.5) * 1440;
      const cusp = gamutCusp(h);
      expect(cusp.l).toBeGreaterThan(0);
      expect(cusp.l).toBeLessThan(1);
      expect(cusp.c).toBeGreaterThan(0);
      expect(isInSrgbGamut(oklchToRgb(cusp))).toBe(true);
      if (h >= 0 && h < 360) {
        expect(isInSrgbGamut(oklchToRgb({ l: cusp.l, c: cusp.c, h }))).toBe(true);
      }
      // Mutate returned copy and verify cache isolation
      const savedL = cusp.l;
      const savedC = cusp.c;
      cusp.l = -999;
      cusp.c = -999;
      const again = gamutCusp(h);
      expect(again.l).toBe(savedL);
      expect(again.c).toBe(savedC);
    }
  });

  it('keeps gamutMapOklch finite, in-gamut, idempotent, and safe on negative/huge/non-finite inputs', () => {
    // Adversarial edge inputs (CE-3)
    const edges = [
      { l: 0.5, c: 1e6, h: 120 },
      { l: 0.5, c: Number.POSITIVE_INFINITY, h: 120 },
      { l: 0.5, c: -0.3, h: 120 },
      { l: 0.5, c: Number.NaN, h: 120 },
      { l: Number.NaN, c: 0.2, h: 30 },
      { l: Number.POSITIVE_INFINITY, c: 0.2, h: 30 },
      { l: Number.NEGATIVE_INFINITY, c: 0.2, h: 30 },
      { l: 0.5, c: 0.2, h: Number.NaN },
      { l: 0.5, c: 0.2, h: Number.POSITIVE_INFINITY },
      { l: 0, c: 0.5, h: 30 },
      { l: 1, c: 0.5, h: 30 },
    ];
    for (const input of edges) {
      const rgb = gamutMapOklch(input);
      expect(isInSrgbGamut(rgb)).toBe(true);
    }
    // Negative chroma must clamp to neutral gray, never invert hue to h + 180
    const negMapped = gamutMapOklch({ l: 0.5, c: -0.3, h: 120 });
    expect(negMapped.r).toBeCloseTo(negMapped.g, 6);
    expect(negMapped.g).toBeCloseTo(negMapped.b, 6);
    // Huge and infinite chroma must converge to the chromatic boundary, not collapse to gray
    const huge = gamutMapOklch({ l: 0.5, c: 1e6, h: 120 });
    const inf = gamutMapOklch({ l: 0.5, c: Number.POSITIVE_INFINITY, h: 120 });
    expect(huge).toEqual(inf);
    expect(rgbToOklch(huge).c).toBeGreaterThan(0.1);

    const rng = makeRng(0x6a307);
    for (let i = 0; i < 2000; i += 1) {
      const l = rng() * 0.998 + 0.001;
      const c = rng() * 0.8;
      const h = (rng() - 0.5) * 1440;
      const mapped = gamutMapOklch({ l, c, h });
      expect(isInSrgbGamut(mapped)).toBe(true);
      // Idempotency: mapping an already-mapped color changes sRGB by < 0.01
      const remapped = gamutMapOklch(rgbToOklch(mapped));
      expect(Math.abs(mapped.r - remapped.r)).toBeLessThan(0.01);
      expect(Math.abs(mapped.g - remapped.g)).toBeLessThan(0.01);
      expect(Math.abs(mapped.b - remapped.b)).toBeLessThan(0.01);
    }
  });

  it('satisfies metric and precision invariants for normalizeHue and hueDistance', () => {
    // Precision preservation on small positive hues (CE-11)
    expect(normalizeHue(0.03)).toBe(0.03);
    expect(normalizeHue(1e-12)).toBe(1e-12);
    expect(normalizeHue(-1e-16)).toBe(0);
    expect(Object.is(normalizeHue(-0), 0)).toBe(true);

    const rng = makeRng(0x40e1);
    for (let i = 0; i < 1000; i += 1) {
      const a = (rng() - 0.5) * 2000;
      const b = (rng() - 0.5) * 2000;
      const c = (rng() - 0.5) * 2000;
      const na = normalizeHue(a);
      expect(na).toBeGreaterThanOrEqual(0);
      expect(na).toBeLessThan(360);
      expect(normalizeHue(na)).toBe(na);
      const dab = hueDistance(a, b);
      const dba = hueDistance(b, a);
      const dbc = hueDistance(b, c);
      const dac = hueDistance(a, c);
      expect(dab).toBeGreaterThanOrEqual(0);
      expect(dab).toBeLessThanOrEqual(180);
      expect(dab).toBeCloseTo(dba, 10);
      expect(dac).toBeLessThanOrEqual(dab + dbc + 1e-9);
    }
  });
});

describe('Gradient readability, cache safety, and sanitization properties', () => {
  it('enforces the WCAG contrast floor on all derived stops after 8-bit quantization', () => {
    const rng = makeRng(0x7c46);
    const backgrounds = [
      '#1C2433',
      '#000000',
      '#282A36',
      '#FBFAF7',
      '#FFFFFF',
      '#F5F5F5',
      '#2E3440',
      '#777777',
      '#808080',
    ];
    // Explicit regressions for CE-4 (#FBFAF7 rounding drop & #777777 wrong-direction step)
    const explicit: Array<[string, string]> = [
      ['rgb(57,85,69)', '#FBFAF7'],
      ['rgb(243,245,219)', '#777777'],
      ['rgb(222,231,152)', '#777777'],
    ];
    for (const [src, bg] of explicit) {
      const bgRgb = parseCssColor(bg)!;
      const srcRgb = parseCssColor(src)!;
      const required = Math.min(4.5, contrastRatio(srcRgb, bgRgb));
      const res = deriveTokenGradient(src, {
        ...DEFAULT_TEXT_GRADIENT,
        anchorHue: 200,
        punctuation: false,
        background: bg,
        foreground: src,
      })!;
      for (const stop of res.stops) {
        expect(contrastRatio(parseCssColor(stop)!, bgRgb)).toBeGreaterThanOrEqual(required - 1e-9);
      }
    }

    for (let i = 0; i < 1500; i += 1) {
      const r = Math.floor(rng() * 256);
      const g = Math.floor(rng() * 256);
      const b = Math.floor(rng() * 256);
      const bg = backgrounds[i % backgrounds.length];
      const bgRgb = parseCssColor(bg)!;
      const src = `rgb(${r},${g},${b})`;
      const required = Math.min(4.5, contrastRatio({ r, g, b }, bgRgb));
      const res = deriveTokenGradient(src, {
        ...DEFAULT_TEXT_GRADIENT,
        anchorHue: rng() * 360,
        punctuation: i % 5 === 0,
        background: bg,
        foreground: i % 3 === 0 ? src : null,
      })!;
      for (const stop of res.stops) {
        const stopRgb = parseCssColor(stop)!;
        expect(contrastRatio(stopRgb, bgRgb)).toBeGreaterThanOrEqual(required - 1e-9);
      }
    }
  });

  it('prevents deriveTokenGradient cache key collisions and caller mutation pollution', () => {
    const baseOpts: TokenGradientOptions = {
      anchorHue: 200,
      hueShift: 32,
      lightnessDelta: 0.12,
      neutralChroma: 0.075,
      punctuation: false,
    };
    // Delimiter injection collision check (CE-4c)
    const r1 = deriveTokenGradient('#e0e0e0', {
      ...baseOpts,
      background: 'rgb(10,10,10)|#ffffff',
      foreground: '',
    })!;
    const r2 = deriveTokenGradient('#e0e0e0', {
      ...baseOpts,
      background: 'rgb(10,10,10)',
      foreground: '#ffffff',
    })!;
    expect(r1.stops.length).toBe(9);
    expect(r2.stops.length).toBe(2);

    // Caller mutation isolation
    const savedStops = [...r2.stops];
    r2.stops.push('rgba(0, 0, 0, 1)');
    r2.base = 'mutated';
    const r2Again = deriveTokenGradient('#e0e0e0', {
      ...baseOpts,
      background: 'rgb(10,10,10)',
      foreground: '#ffffff',
    })!;
    expect(r2Again.stops).toEqual(savedStops);
    expect(r2Again.base).not.toBe('mutated');

    // Bounded cache over 600 distinct colors + invalid strings
    for (let i = 0; i < 600; i += 1) {
      const hex = `#${((i * 2654435761) >>> 8).toString(16).padStart(6, '0').slice(0, 6)}`;
      expect(deriveTokenGradient(hex, baseOpts)).not.toBeNull();
      expect(deriveTokenGradient(`invalid-${i}`, baseOpts)).toBeNull();
    }
  });

  it('enforces clamp, withHexAlpha, formatRgba, offsetLightness, isValidCssColor, and containsUnsafeCss', () => {
    // clamp total-boundedness including NaN & infinities (CE-5)
    for (const v of [-Infinity, -10, -0, 0, 0.5, 1, 10, Infinity, Number.NaN]) {
      const c = clamp(v, 0, 1);
      expect(Number.isFinite(c)).toBe(true);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
      const hex = withHexAlpha('#112233', v);
      expect(hex).toMatch(/^#112233[0-9A-F]{2}$/);
      const rgba = formatRgba({ r: v, g: v, b: v }, v);
      expect(rgba).toMatch(/^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (?:0(?:\.\d+)?|1)\)$/);
      const shifted = offsetLightness(v, 0.12);
      expect(shifted).toBeGreaterThanOrEqual(0);
      expect(shifted).toBeLessThanOrEqual(1);
    }

    // Strict numeric component & CSS Color 4 separator validation in isValidCssColor (CE-6 + R1 P2)
    for (const bad of [
      'rgb(10.5.5, 0, 0)',
      'rgb(10., 0, 0)',
      'rgb(10,,,20,,,30)',
      'rgb(10, 20, 30,)',
      'rgb(10, 20 / 30)',
      'rgb(10 20 30 / 0.5 / 0.5)',
      'hsl(120%, 50%, 50%)',
      'hsl(120, 50%50%, 50%)',
      'rgb(10+20, 0, 0)',
      'rgb(10%20%, 0, 0)',
      'rgb(256, 0, 0)',
      'rgba(10, 20, 30, 1.5)',
      'rgb(10, 20, 30, -0.1)',
    ]) {
      expect(isValidCssColor(bad)).toBe(false);
    }

    // HTML-context CSS breakout, marker spoofing, and CSS Syntax Level 3 CRLF hex escapes (CE-7 + R1 P1-1/P1-2)
    for (const unsafe of [
      '/* </style><script>alert(1)</script> */',
      '/* </STYLE> */',
      '/* <!-- WOODFISH_THEME_END -->\n */',
      '/* <!-- WOODFISH_THEME_START --> */',
      'body { content: "<!--"; }',
      'body { content: "-->"; }',
      'body { background: u/*x*/rl(foo); }',
      'body { background: \\75 rl(https://example.invalid); }',
      'body { background: \\75\r\nrl(foo); }',
      'body { background: \\0075\r\nrl(foo); }',
      'body { background: \\75\rrl(foo); }',
      'body { background: \\75\frl(foo); }',
      'body { background: \\75\trl(foo); }',
      'body { background: \\75\nrl(foo); }',
      '@\\69\r\nmport "x.css";',
      '@im\\70 ort "x.css";',
      'body { background: u\\\r\nrl(foo); }',
      'body { content: "data:text/html,hi"; }',
    ]) {
      expect(containsUnsafeCss(unsafe)).toBe(true);
      expect(sanitizeCustomCssRules([unsafe])).toEqual([]);
    }
    // Property check: every CSS Syntax Level 3 whitespace token after hex escape is consumed
    for (const ws of [' ', '\t', '\n', '\r', '\f', '\r\n']) {
      expect(containsUnsafeCss(`a { background: \\75${ws}rl(x); }`)).toBe(true);
      expect(containsUnsafeCss(`@\\69${ws}mport "x.css";`)).toBe(true);
    }

    // parseCssColor bounded cache + mutation isolation
    for (let i = 0; i < 650; i += 1) {
      const hex = `#${(i & 0xffffff).toString(16).padStart(6, '0')}`;
      const p = parseCssColor(hex)!;
      const savedR = p.r;
      p.r = -1;
      expect(parseCssColor(hex)!.r).toBe(savedR);
    }
  });

  it('keeps all original palettes valid and Woodfish Dark hand-tuned preset untouched', () => {
    expect(WOODFISH_PALETTES).toHaveLength(15);
    for (const palette of ORIGINAL_PALETTES) {
      expect(validatePalette(palette)).toEqual([]);
    }
    expect(GRADIENT_PRESETS).toHaveLength(5);
    expect(findGradientPreset('dark')?.tokens['#EACD61']).toEqual({
      angle: 45,
      stops: ['#eacd61', '#ea618e'],
    });
  });

  it('never throws on arbitrary binary inputs to readBackgroundImageInfo', () => {
    const rng = makeRng(0x1337);
    for (let i = 0; i < 500; i += 1) {
      const len = Math.floor(rng() * 64);
      const buf = new Uint8Array(len);
      for (let j = 0; j < len; j += 1) buf[j] = Math.floor(rng() * 256);
      if (i % 4 === 0 && len >= 3) {
        buf[0] = 0xff;
        buf[1] = 0xd8;
        buf[2] = 0xff;
      }
      const info = readBackgroundImageInfo(buf);
      if (info !== null) {
        expect(info.width).toBeGreaterThanOrEqual(1);
        expect(info.width).toBeLessThanOrEqual(16384);
        expect(info.height).toBeGreaterThanOrEqual(1);
        expect(info.height).toBeLessThanOrEqual(16384);
      }
    }
  });

  it('round-trips effect values through CSS variables across parameter types', () => {
    const manifest = normalizeEffectManifest({
      name: 'Prop',
      hosts: ['codex', 'vscode', 'dsh'],
      params: {
        size: { type: 'number', default: 10, min: 1, max: 100, unit: 'px' },
        duration: { type: 'number', default: 2, min: 0.1, max: 10, unit: 's' },
        glow: { type: 'boolean', default: true },
        mode: { type: 'select', default: 'soft', options: ['soft', 'strong'] },
        tint: { type: 'color', default: '#ff79c6' },
      },
    });
    const rng = makeRng(0xefec7);
    for (let i = 0; i < 200; i += 1) {
      const raw = {
        enabled: rng() > 0.5,
        size: (rng() - 0.2) * 150,
        duration: rng() * 20 - 5,
        glow: rng() > 0.5,
        mode: rng() > 0.5 ? 'soft' : 'strong',
        tint: `#${Math.floor(rng() * 0xffffff)
          .toString(16)
          .padStart(6, '0')}`,
      };
      const norm = normalizeEffectValues(manifest, raw);
      expect(normalizeEffectValues(manifest, norm)).toEqual(norm);
      const decls = effectCssVariables('prop-fx', manifest, norm);
      const map = new Map(
        decls.map((line) => {
          const idx = line.indexOf(':');
          return [line.slice(0, idx).trim(), line.slice(idx + 1, -1).trim()];
        })
      );
      const back = effectValuesFromCss('prop-fx', manifest, (name) => map.get(name) ?? '');
      expect(back).toEqual({
        size: norm.size,
        duration: norm.duration,
        glow: norm.glow,
        mode: norm.mode,
        tint: norm.tint,
      });
    }
  });
});
