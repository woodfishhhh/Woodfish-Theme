import * as fs from 'fs';
import * as path from 'path';
import { WOODFISH_PALETTES, findGradientPreset } from '@woodfish/theme-core';
import {
  DEFAULT_RUNTIME_SETTINGS,
  buildRuntimeCss,
  normalizeRuntimeSettings,
} from '../services/runtime/payloadBuilder';
import {
  WOODFISH_MARKER_END,
  WOODFISH_MARKER_START,
  hasWoodfishPayload,
  injectWorkbenchPayload,
  removeWorkbenchPayload,
} from '../services/runtime/workbenchPatcher';

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLE_ASSETS = {
  activityBar: '.activitybar { color: inherit; }',
  tabBar: '.tab { border-radius: 6px; }',
  overlayBootstrap: '(() => {})();',
  nativeWindowHook: '',
  cursorCore: 'div.cursor { animation: c 8s; border-radius: 2px; }',
  cursorGlow: 'div.cursor::after { filter: none !important; opacity: 0.7 !important; }',
};

describe('VS Code workbenchPatcher & multi-platform export properties', () => {
  it("round-trips and idempotently overwrites workbench HTML even with $& / $$ / $' payloads (CE-9)", () => {
    const rng = makeRng(0x9a7c4);
    const dollarPayloads = [
      "<style>/* $& $$ $' $` $1 */ .a { color: red; }</style>",
      '<script>const r = "x".replace(/x/, "$&$$");</script>',
      '<style>.a::after { content: "$&</html>"; }</style>',
      '<style>/* <!-- WOODFISH_THEME_END -->\n */ .a { color: red; }</style>',
      `<style>/* ${WOODFISH_MARKER_START} ${WOODFISH_MARKER_END} */</style>`,
      'plain payload',
    ];
    const htmlTemplates = [
      '<!doctype html><html><head><title>VS</title></head><body>ok</body></html>',
      '<!doctype html>\r\n<html>\r\n<body>\r\n  <div>hi</div>\r\n</body>\r\n</html>\r\n',
      '<div>no closing html tag</div>',
      '<div>trailing newline</div>\n',
      '<!doctype html><html><body></body></html>',
    ];

    for (let i = 0; i < 120; i += 1) {
      const html = htmlTemplates[i % htmlTemplates.length];
      const p1 = `${dollarPayloads[i % dollarPayloads.length]}\n/* seed=${Math.floor(rng() * 1e6)} */`;
      const p2 = `${dollarPayloads[(i + 1) % dollarPayloads.length]}\n/* v2=${i} */`;

      const once = injectWorkbenchPayload(html, p1);
      expect(hasWoodfishPayload(once)).toBe(true);
      expect(once).toContain(p1);

      // Exact remove(inject(html, p1)) === html roundtrip even with spoofed inner markers (R1 P1-2)
      expect(removeWorkbenchPayload(once)).toBe(html);
      expect(hasWoodfishPayload(removeWorkbenchPayload(once))).toBe(false);
      // Removing from clean HTML is a no-op
      expect(removeWorkbenchPayload(html)).toBe(html);

      // Overwrite idempotency: inject(inject(html, p1), p2) === inject(html, p2)
      const replaced = injectWorkbenchPayload(once, p2);
      const direct = injectWorkbenchPayload(html, p2);
      expect(replaced).toBe(direct);
      expect(removeWorkbenchPayload(replaced)).toBe(html);
    }
  });

  it('preserves squircle default-on, Woodfish Dark preset, and overlay-bootstrap named exports', () => {
    expect(DEFAULT_RUNTIME_SETTINGS.squircleCorners.enabled).toBe(true);
    const defaultCss = buildRuntimeCss(DEFAULT_RUNTIME_SETTINGS, SAMPLE_ASSETS);
    expect(defaultCss).toContain('@supports (corner-shape: squircle)');
    expect(defaultCss).not.toContain('NaN');
    expect(defaultCss).not.toContain('undefined');

    // Normalization idempotency across random partial settings
    const rng = makeRng(0x5e71);
    for (let i = 0; i < 60; i += 1) {
      const norm = normalizeRuntimeSettings({
        overlay: {
          enabled: rng() > 0.2,
          hueShift: (rng() - 0.5) * 400,
          lightnessDelta: (rng() - 0.5) * 2,
          neutralChroma: (rng() - 0.5) * 2,
          angle: rng() * 720 - 180,
        },
        squircleCorners: { enabled: rng() > 0.3 },
        syntaxGradient: {
          enabled: rng() > 0.2,
          customRules: [
            '/* </style><script>x</script> */',
            '/* <!-- WOODFISH_THEME_END -->\n */',
            'body { background: \\75\r\nrl(evil); }',
            '.valid { opacity: 1; }',
          ],
        },
        glow: { enabled: rng() > 0.2, intensity: rng() * 10 - 2 },
      });
      expect(normalizeRuntimeSettings(norm)).toEqual(norm);
      expect(norm.syntaxGradient.customRules).toEqual(['.valid { opacity: 1; }']);
      const css = buildRuntimeCss(norm, SAMPLE_ASSETS);
      expect(css).not.toContain('NaN');
      expect(css).not.toContain('<script>');
    }

    // Committed overlay-bootstrap.js keeps critical named symbols and zero workspace imports
    const bootstrapPath = path.resolve(__dirname, '../../themes/shared/overlay-bootstrap.js');
    const bootstrap = fs.readFileSync(bootstrapPath, 'utf-8');
    for (const sym of [
      'function deriveTokenGradient(',
      'function parseCssColor(',
      'function gamutMapOklch(',
      'function maxChromaInGamut(',
      'function gamutCusp(',
    ]) {
      expect(bootstrap).toContain(sym);
    }
    expect(bootstrap).not.toContain('@woodfish/');

    // Woodfish Dark preset and all 15 palettes stay complete
    expect(WOODFISH_PALETTES).toHaveLength(15);
    const darkPreset = findGradientPreset('dark');
    expect(darkPreset?.tokens['#D0D7E4'].stops).toHaveLength(9);
  });
});
