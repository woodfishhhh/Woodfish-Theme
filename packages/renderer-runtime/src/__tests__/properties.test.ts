import { normalizeSquircleView } from '../hostAdapter';
import { nativeCorner } from '../nativeCorners';
import {
  SQUIRCLE_K,
  SQUIRCLE_MAX_SCALE,
  SQUIRCLE_MIN_SCALE,
  SQUIRCLE_SHAPES,
  buildHostCornerCss,
  buildSquircleCss,
  normalizeSquircleScale,
  normalizeSquircleShape,
  prepareCornerRadii,
  scaleCornerRadius,
  squircleExponent,
} from '../squircle';
import { createStyleManager } from '../styleManager';

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hasBalancedDelimiters(css: string): boolean {
  let braces = 0;
  let parens = 0;
  for (const ch of css) {
    if (ch === '{') braces += 1;
    else if (ch === '}') braces -= 1;
    else if (ch === '(') parens += 1;
    else if (ch === ')') parens -= 1;
    if (braces < 0 || parens < 0) return false;
  }
  return braces === 0 && parens === 0;
}

describe('Squircle & nativeCorner CSS safety and geometry properties', () => {
  it('normalizes extreme/invalid scale and shape inputs into safe CSS tokens without NaN or injection', () => {
    const rng = makeRng(0x501c1e);
    const adversarialScales: unknown[] = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -100,
      -0,
      0,
      0.5,
      1,
      1.78,
      2.4,
      999,
      '2; } body { display: none; }',
      null,
      undefined,
    ];
    const adversarialShapes: unknown[] = [
      ...SQUIRCLE_SHAPES,
      '',
      'round',
      'squircle; } body { color: red; }',
      null,
      undefined,
      123,
    ];

    for (const rawScale of adversarialScales) {
      const s = normalizeSquircleScale(rawScale);
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(SQUIRCLE_MIN_SCALE);
      expect(s).toBeLessThanOrEqual(SQUIRCLE_MAX_SCALE);
    }

    for (let i = 0; i < 400; i += 1) {
      const scale =
        i < adversarialScales.length ? (adversarialScales[i] as number) : (rng() - 0.3) * 10;
      const shape =
        i < adversarialShapes.length
          ? (adversarialShapes[i] as string)
          : SQUIRCLE_SHAPES[Math.floor(rng() * SQUIRCLE_SHAPES.length)];
      const normShape = normalizeSquircleShape(shape);
      expect(SQUIRCLE_SHAPES).toContain(normShape);
      expect([1.6, 2, 2.4, 3]).toContain(squircleExponent(shape));

      const css = buildHostCornerCss(':root', ['--radius-md', '--radius-lg'], '.rounded-full', {
        scale,
        shape,
      });
      expect(hasBalancedDelimiters(css)).toBe(true);
      expect(css).not.toContain('NaN');
      expect(css).not.toContain('Infinity');
      expect(css).not.toContain('display: none');
      expect(css).toContain('@supports (corner-shape: squircle)');
    }

    // Default-on squircle view contract
    expect(normalizeSquircleView(true)).toEqual({
      enabled: true,
      scale: SQUIRCLE_K,
      shape: 'squircle',
      scanHardcoded: true,
    });
    expect(normalizeSquircleView({ enabled: true })).toEqual({
      enabled: true,
      scale: SQUIRCLE_K,
      shape: 'squircle',
      scanHardcoded: true,
    });
  });

  it('scales radii exclusively on [5, 100) and matches CSS eligible() indicator semantics', () => {
    const rng = makeRng(0x5ca1e);
    const evalEligible = (r: number): number => {
      const sign = (x: number): number => (x > 0 ? 1 : x < 0 ? -1 : 0);
      return (1 - Math.max(0, sign(5 - r))) * Math.max(0, sign(100 - r));
    };
    const boundary = [-10, 0, 1, 4, 4.9999, 5, 5.0001, 12, 99.9999, 100, 100.0001, 9999];
    for (let i = 0; i < 500; i += 1) {
      const px = i < boundary.length ? boundary[i] : rng() * 250 - 20;
      const scaled = scaleCornerRadius(px);
      const inRange = px >= 5 && px < 100;
      expect(evalEligible(px)).toBe(inRange ? 1 : 0);
      expect(scaled).toBe(inRange ? px * SQUIRCLE_K : px);
    }
  });

  it('prevents nativeCorner double-prefixing, unclosed var corruption, and cache pollution (CE-8)', () => {
    // Already-prefixed --woodfish-original vars must never be wrapped twice
    const already = nativeCorner('var(--woodfish-original--radius-md)');
    expect(already.radius).not.toContain('--woodfish-original--woodfish-original');

    // Unclosed var() must not drop trailing character
    const unclosed = nativeCorner('var(--radius-md');
    expect(unclosed.radius).toContain('var(--radius-md)');

    // Malformed border-radius numeric tokens (including trailing-dot 10.px) must not be rewritten
    expect(prepareCornerRadii('a { border-radius: ..px; }')).toBe('a { border-radius: ..px; }');
    expect(prepareCornerRadii('a { border-radius: 10.px; }')).toBe('a { border-radius: 10.px; }');
    expect(prepareCornerRadii('a { border-radius: var(--r, 10.px); }')).toBe(
      'a { border-radius: var(--r, 10.px); }'
    );
    expect(prepareCornerRadii('a { border-radius: 1.2.3px; }')).toBe(
      'a { border-radius: 1.2.3px; }'
    );

    // Bounded cache (> 512 entries) + mutation isolation across 650 unique radii
    for (let i = 0; i < 650; i += 1) {
      const token =
        i % 3 === 0 ? `${5 + (i % 90)}px` : i % 3 === 1 ? `var(--radius-${i})` : `${i}%`;
      const got = nativeCorner(token);
      const expectedRadius = got.radius;
      const expectedShape = got.shape;
      got.radius = 'mutated';
      got.shape = 'mutated';
      const again = nativeCorner(token);
      expect(again.radius).toBe(expectedRadius);
      expect(again.shape).toBe(expectedShape);
      if (token.endsWith('%')) expect(again.shape).toBe('round');
    }

    // buildSquircleCss always preserves valid braces with prepared radii
    const prepared = buildSquircleCss(
      prepareCornerRadii('.a { border-radius: 12px !important; } .b { border-radius: 50%; }')
    );
    expect(hasBalancedDelimiters(prepared)).toBe(true);
  });
});

describe('createStyleManager mount/remove state-machine properties', () => {
  it('maintains exact bijection between tracked names and mounted <style> nodes', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const manager = createStyleManager({ idPrefix: 'wf-prop-', container: () => host });
    const rng = makeRng(0x5771e);
    const keys = ['palette', 'corners', 'background', 'code', 'custom'];
    const model = new Map<string, string>();

    try {
      for (let step = 0; step < 300; step += 1) {
        const op = Math.floor(rng() * 10);
        const key = keys[Math.floor(rng() * keys.length)];
        if (op < 5) {
          const css = op === 0 ? '   ' : `.k-${key} { opacity: ${step % 10}; }`;
          manager.upsert(key, css);
          if (css.trim().length === 0) model.delete(key);
          else model.set(key, css);
        } else if (op < 8) {
          manager.remove(key);
          model.delete(key);
        } else {
          manager.removeAll();
          model.clear();
        }
        expect([...manager.names()].sort()).toEqual([...model.keys()].sort());
        expect(host.querySelectorAll('style')).toHaveLength(model.size);
        for (const [k, expectedCss] of model) {
          const el = host.querySelector(`#wf-prop-${k}`);
          expect(el?.textContent).toBe(expectedCss);
        }
      }
      // Final removeAll leaves zero residue
      manager.removeAll();
      expect(manager.names()).toEqual([]);
      expect(host.children).toHaveLength(0);
    } finally {
      manager.removeAll();
      host.remove();
    }
  });
});
