import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_BEARDED_THEME_VARIABLES,
  DEFAULT_RUNTIME_SETTINGS,
  buildRuntimeBootstrap,
  buildRuntimeCss,
  buildRuntimePayload,
  normalizeRuntimeSettings,
} from '../services/runtime/payloadBuilder';
import { readSettingSchemas } from './support/settingsSchema';

describe('runtime payload builder', () => {
  const assets = {
    themeVariables: DEFAULT_BEARDED_THEME_VARIABLES,
    activityBar: '.activity { color: red; }',
    tabBar: '.tab { color: blue; }',
    nativeWindowHook: '',
    overlayBootstrap: '(() => { document.documentElement.dataset.woodfishOverlay = "active"; })();',
    cursorCore:
      'div.cursor { animation: 30s linear infinite alternate bp-animation !important; border-radius: 2px !important; }',
    cursorGlow: 'div.cursor::after { box-shadow: 0 0 15px rgba(255, 255, 255, 0.7) !important; }',
  };
  const settingSchemas = readSettingSchemas<{ default: unknown }>();
  const realCursorAssets = {
    themeVariables: DEFAULT_BEARDED_THEME_VARIABLES,
    activityBar: '.activity { color: red; }',
    tabBar: '.tab { color: blue; }',
    nativeWindowHook: '',
    overlayBootstrap: fs.readFileSync(
      path.resolve(__dirname, '../../themes/shared/overlay-bootstrap.js'),
      'utf-8'
    ),
    cursorCore: fs.readFileSync(
      path.resolve(__dirname, '../../themes/shared/cursor-core.css'),
      'utf-8'
    ),
    cursorGlow: fs.readFileSync(
      path.resolve(__dirname, '../../themes/shared/cursor-glow.css'),
      'utf-8'
    ),
  };
  const draculaCursorDefaults = {
    animationDuration: 12,
    gradientStops: ['#ff79c6', '#bd93f9', '#8be9fd', '#50fa7b', '#8be9fd', '#bd93f9', '#ff79c6'],
    borderRadius: 1,
    glowBlur: 0,
    glowOpacity: 0.45,
  };

  it('builds combined css and applies runtime overrides', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        syntaxGradient: {
          enabled: true,
          customRules: ['.mtk7 { letter-spacing: 0.02em; }'],
        },
        glow: {
          enabled: true,
          intensity: 0.5,
        },
        cursor: {
          enabled: true,
          animationDuration: 12,
          borderRadius: 6,
          glow: false,
          gradientStops: ['#111111', '#222222', '#333333'],
          customRules: ['div.cursor { width: 3px !important; }'],
        },
      }),
      assets
    );

    expect(css).toContain('--woodfish-activity-badge-gradient');
    expect(css).toContain('--woodfish-tab-border-gradient');
    expect(css).toContain('.activity { color: red; }');
    expect(css).toContain('[data-woodfish-overlay-token="true"]');
    expect(css).toContain('--woodfish-overlay-hue-shift: 32');
    expect(css).toContain('--woodfish-overlay-lightness-delta: 0.12');
    expect(css).toContain('0 0 2px var(--woodfish-overlay-glow-near)');
    expect(css).toContain('0 0 5px var(--woodfish-overlay-glow-mid)');
    expect(css).toContain('animation: 12s linear infinite alternate bp-animation !important;');
    expect(css).toContain('border-radius: calc(6px * var(--squircle-k, 1)) !important;');
    expect(css).toContain('linear-gradient(180deg, #111111, #222222, #333333)');
    expect(css).not.toContain('box-shadow: 0 0 15px rgba(255, 255, 255, 0.7) !important;');
    expect(css).toContain('.mtk7 { letter-spacing: 0.02em; }');
    expect(css).toContain('div.cursor { width: 3px !important; }');
  });

  it('omits disabled feature layers', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        syntaxGradient: { enabled: false },
        glow: { enabled: false },
        cursor: { enabled: false },
      }),
      assets
    );

    expect(css).toContain('--woodfish-activity-badge-gradient');
    expect(css).toContain('.activity { color: red; }');
    expect(css).toContain('.tab { color: blue; }');
    expect(css).not.toContain('[data-woodfish-overlay-token="true"] {');
    expect(css).not.toContain('text-shadow');
    expect(css).not.toContain('div.cursor');
  });

  it('exposes the expected defaults for an enabled integrated theme', () => {
    expect(DEFAULT_RUNTIME_SETTINGS.runtime).toEqual({ fixChecksums: true });
    expect(DEFAULT_RUNTIME_SETTINGS.glass).toMatchObject({
      enabled: false,
      mode: 'blur',
      blur: 30,
      saturate: 125,
      opacity: 0.7,
      borderRadius: 0,
    });
    expect(DEFAULT_RUNTIME_SETTINGS.overlay).toEqual({
      enabled: true,
      hueShift: 32,
      lightnessDelta: 0.12,
      neutralChroma: 0.075,
      angle: 45,
      style: 'modern',
    });
    expect(DEFAULT_RUNTIME_SETTINGS.syntaxGradient.enabled).toBe(true);
    expect(
      (DEFAULT_RUNTIME_SETTINGS.syntaxGradient as Record<string, unknown>).preset
    ).toBeUndefined();
    expect(DEFAULT_RUNTIME_SETTINGS.glow.enabled).toBe(true);
    expect(DEFAULT_RUNTIME_SETTINGS.cursor.enabled).toBe(true);
    expect(settingSchemas['woodfishTheme.runtime.enabled']).toBeUndefined();
    expect(settingSchemas['woodfishTheme.overlay.enabled'].default).toBe(true);
    expect(settingSchemas['woodfishTheme.overlay.hueShift'].default).toBe(32);
    expect(settingSchemas['woodfishTheme.overlay.lightnessDelta'].default).toBe(0.12);
    expect(settingSchemas['woodfishTheme.overlay.neutralChroma'].default).toBe(0.075);
    expect(settingSchemas['woodfishTheme.overlay.angle'].default).toBe(45);
    expect(settingSchemas['woodfishTheme.runtime.autoSwitchTheme']).toBeUndefined();
    expect(settingSchemas['woodfishTheme.runtime.reapplyOnStartup']).toBeUndefined();
    expect(settingSchemas['woodfishTheme.syntaxGradient.preset']).toBeUndefined();
    expect(settingSchemas['woodfishTheme.cursor.enabled'].default).toBe(true);
  });

  it('ships the bootstrap only while text gradient, glow or effect plugins need it', () => {
    const enabled = buildRuntimePayload(DEFAULT_RUNTIME_SETTINGS, realCursorAssets);
    const cursorOnlySettings = normalizeRuntimeSettings({
      squircleCorners: { enabled: false },
      syntaxGradient: { enabled: false },
      glow: { enabled: false },
      cursor: { enabled: true },
      effects: { enabled: false },
    });

    expect(enabled.bootstrap).toContain('MAX_TOKENS_PER_FRAME=600');
    for (const exception of [
      '.monaco-switch-thumb',
      '.accounts-avatar',
      '.monaco-count-badge',
      '.chat-submit-button',
    ])
      expect(enabled.css).toContain(exception);
    expect(buildRuntimeBootstrap(cursorOnlySettings, realCursorAssets)).toBe('');
    expect(buildRuntimePayload(cursorOnlySettings, realCursorAssets).css).toContain('div.cursor');
  });

  it('points the bootstrap at the effect plugins only while they are on', () => {
    const url = 'vscode-file://vscode-app/c%3A/Users/me/globalStorage/woodfish/effects/';
    const on = buildRuntimeCss(DEFAULT_RUNTIME_SETTINGS, { ...realCursorAssets, effectsUrl: url });
    expect(on).toContain(`--woodfish-effects-url: "${url}";`);
    const off = buildRuntimeCss(normalizeRuntimeSettings({ effects: { enabled: false } }), {
      ...realCursorAssets,
      effectsUrl: url,
    });
    expect(off).not.toContain('--woodfish-effects-url');
    const effectsOnly = normalizeRuntimeSettings({
      syntaxGradient: { enabled: false },
      glow: { enabled: false },
      cursor: { enabled: false },
    });
    expect(buildRuntimeBootstrap(effectsOnly, realCursorAssets)).not.toBe('');
  });

  it('deduplicates cursor selectors and shared keyframes in the runtime payload', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: { enabled: true },
      }),
      realCursorAssets
    );

    expect(css.match(/@keyframes bp-animation\b/g)).toHaveLength(1);
    expect(css.match(/div\.cursor\s*\{/g)).toHaveLength(1);
    expect(css.match(/div\.cursor::before\s*\{/g)).toHaveLength(1);
    expect(css.match(/div\.cursor::after\s*\{/g)).toHaveLength(1);
  });

  it('keeps cursor glow filter-free by default and applies configured opacity', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: {
          enabled: true,
          glow: true,
          glowOpacity: 0.45,
        },
      }),
      realCursorAssets
    );
    const glowLayer = css.match(/div\.cursor::after\s*\{[\s\S]*?\}/)?.[0];

    expect(glowLayer).toContain('filter: var(--woodfish-cursor-glow-filter, none) !important;');
    expect(glowLayer).toContain('opacity: var(--woodfish-cursor-glow-opacity, 0.7) !important;');
    expect(css).toContain('--woodfish-cursor-glow-filter: none;');
    expect(css).toContain('--woodfish-cursor-glow-opacity: 0.45;');
    expect(css).toContain(
      'linear-gradient(180deg, #ff2d95, #ff4500, #ffd700, #7cfc00, #00ffff, #1e90ff, #9370db, #ff00ff, #ff1493)'
    );
    expect(glowLayer).not.toContain('brightness(');
  });

  it('allows cursor blur as an explicit opt-in', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: {
          enabled: true,
          glow: true,
          glowBlur: 6,
        },
      }),
      realCursorAssets
    );
    const glowLayer = css.match(/div\.cursor::after\s*\{[\s\S]*?\}/)?.[0];

    expect(glowLayer).toContain('filter: var(--woodfish-cursor-glow-filter, none) !important;');
    expect(css).toContain('--woodfish-cursor-glow-filter: blur(6px);');
  });

  it('uses theme cursor defaults while global cursor settings are untouched', () => {
    const css = buildRuntimeCss(DEFAULT_RUNTIME_SETTINGS, {
      ...realCursorAssets,
      cursorDefaults: draculaCursorDefaults,
    });
    const cursorCore = css.match(/div\.cursor\s*\{[\s\S]*?\}/)?.[0];
    const glowLayer = css.match(/div\.cursor::after\s*\{[\s\S]*?\}/)?.[0];

    expect(cursorCore).toContain(
      'border-radius: var(--woodfish-cursor-border-radius, 2px) !important;'
    );
    expect(css).toContain('--woodfish-cursor-border-radius: 1px;');
    expect(css).toContain('--woodfish-cursor-animation-duration: 12s;');
    expect(css).toContain(
      'linear-gradient(180deg, #ff79c6, #bd93f9, #8be9fd, #50fa7b, #8be9fd, #bd93f9, #ff79c6)'
    );
    expect(glowLayer).toContain('filter: var(--woodfish-cursor-glow-filter, none) !important;');
    expect(css).toContain('--woodfish-cursor-glow-filter: none;');
    expect(css).toContain('--woodfish-cursor-glow-opacity: 0.45;');
  });

  it('preserves explicit cursor settings over theme defaults', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: {
          animationDuration: 5,
          gradientStops: ['#111111', '#222222'],
          borderRadius: 4,
          glowBlur: 3,
          glowOpacity: 0.8,
        },
      }),
      {
        ...realCursorAssets,
        cursorDefaults: draculaCursorDefaults,
      }
    );

    expect(css).toContain('--woodfish-cursor-animation-duration: 5s;');
    expect(css).toContain('linear-gradient(180deg, #111111, #222222)');
    expect(css).toContain('--woodfish-cursor-border-radius: 4px;');
    expect(css).toContain('--woodfish-cursor-glow-filter: blur(3px);');
    expect(css).toContain('--woodfish-cursor-glow-opacity: 0.8;');
  });

  it('preserves explicit cursor settings that equal extension defaults', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: {
          animationDuration: DEFAULT_RUNTIME_SETTINGS.cursor.animationDuration,
          gradientStops: DEFAULT_RUNTIME_SETTINGS.cursor.gradientStops,
          borderRadius: DEFAULT_RUNTIME_SETTINGS.cursor.borderRadius,
          glowBlur: DEFAULT_RUNTIME_SETTINGS.cursor.glowBlur,
          glowOpacity: DEFAULT_RUNTIME_SETTINGS.cursor.glowOpacity,
        },
        explicitSettings: {
          cursor: {
            animationDuration: true,
            gradientStops: true,
            borderRadius: true,
            glowBlur: true,
            glowOpacity: true,
          },
        },
      }),
      {
        ...realCursorAssets,
        cursorDefaults: draculaCursorDefaults,
      }
    );

    expect(css).toContain('--woodfish-cursor-animation-duration: 8s;');
    expect(css).toContain(
      'linear-gradient(180deg, #ff2d95, #ff4500, #ffd700, #7cfc00, #00ffff, #1e90ff, #9370db, #ff00ff, #ff1493)'
    );
    expect(css).toContain('--woodfish-cursor-border-radius: 2px;');
    expect(css).toContain('--woodfish-cursor-glow-filter: none;');
    expect(css).toContain('--woodfish-cursor-glow-opacity: 0.7;');
  });

  it('uses transform-driven cursor flow in the runtime payload', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: { enabled: true },
      }),
      realCursorAssets
    );

    expect(css).toMatch(
      /@keyframes bp-animation\s*\{[\s\S]*?from\s*\{\s*transform: translateY\(0\);\s*\}[\s\S]*?to\s*\{\s*transform: translateY\(-88\.8889%\);\s*\}/
    );
    expect(css).not.toMatch(/@keyframes bp-animation[\s\S]*background-position/);
    expect(css).toContain('will-change: transform !important;');
    expect(css).not.toContain('cursor-hue');
  });

  it('supports shared selectors with theme variable fallbacks', () => {
    const sharedAssets = {
      ...assets,
      activityBar:
        '.activitybar .badge .badge-content { background-image: var(--woodfish-activity-badge-gradient, linear-gradient(45deg, #eacd61, #ea618e)) !important; }',
      tabBar:
        '.tab.tab-actions-right.sizing-fit.has-icon.tab-border-bottom.tab-border-top.active:after { background-image: var(--woodfish-tab-border-gradient, linear-gradient(to right, #eacd61, #ea618e, #3cec85, #61afea)) !important; }',
    };
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        syntaxGradient: { enabled: false },
        glow: { enabled: false },
        cursor: { enabled: false },
      }),
      sharedAssets
    );

    expect(css).toContain('--woodfish-activity-badge-gradient');
    expect(css).toContain('--woodfish-tab-border-gradient');
    expect(css).toContain('.activitybar .badge .badge-content');
    expect(css).toContain(
      '.tab.tab-actions-right.sizing-fit.has-icon.tab-border-bottom.tab-border-top.active:after'
    );
    expect(css).toContain('var(--woodfish-activity-badge-gradient');
    expect(css).toContain('var(--woodfish-tab-border-gradient');
  });

  it('omits theme variable block when assets do not provide it', () => {
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        syntaxGradient: { enabled: false },
        glow: { enabled: false },
        cursor: { enabled: false },
      }),
      {
        activityBar: '.activitybar .badge .badge-content { color: red; }',
        tabBar: '.tab { color: blue; }',
        nativeWindowHook: '',
        overlayBootstrap:
          '(() => { document.documentElement.dataset.woodfishOverlay = "active"; })();',
        cursorCore: 'div.cursor { border-radius: 2px !important; }',
        cursorGlow: 'div.cursor::after { opacity: 0.7 !important; }',
      }
    );

    expect(css).toContain('.activitybar .badge .badge-content');
    expect(css).not.toContain('--woodfish-activity-badge-gradient');
    expect(css).not.toContain('--woodfish-tab-border-gradient');
  });

  it('sanitizes unsafe custom CSS, invalid colors, oversized arrays, and numeric ranges', () => {
    const oversizedRules = Array.from({ length: 40 }, (_, index) => `.mtk${index} { color: red; }`);
    const settings = normalizeRuntimeSettings({
      overlay: {
        hueShift: 900,
        lightnessDelta: -1,
        neutralChroma: Number.POSITIVE_INFINITY,
        angle: 900,
      },
      syntaxGradient: {
        customRules: [
          '.mtk1 { color: red; }',
          '</style><script>alert(1)</script>',
          '.mtk2 { background: url(https://example.com/a.png); }',
          '@import "https://example.com/a.css";',
          ...oversizedRules,
        ],
      },
      glow: {
        intensity: 100,
      },
      cursor: {
        animationDuration: -5,
        borderRadius: 100,
        glowBlur: Number.NaN,
        glowOpacity: -1,
        gradientStops: [
          '#123',
          'rgb(10, 20, 30)',
          'not-a-color',
          '</style>',
          'url(https://example.com/a.png)',
          ...Array.from({ length: 20 }, () => '#abcdef'),
        ],
      },
    });

    expect(settings.syntaxGradient.customRules).toContain('.mtk1 { color: red; }');
    expect(settings.syntaxGradient.customRules).toHaveLength(29);
    expect(settings.syntaxGradient.customRules.join('\n')).not.toMatch(
      /<\/style|<script|@import|url\s*\(/i
    );
    expect(settings.glow.intensity).toBe(3);
    expect(settings.overlay.hueShift).toBe(180);
    expect(settings.overlay.lightnessDelta).toBe(0);
    expect(settings.overlay.neutralChroma).toBe(0.075);
    expect(settings.overlay.angle).toBe(360);
    expect(settings.cursor.animationDuration).toBe(1);
    expect(settings.cursor.borderRadius).toBe(24);
    expect(settings.cursor.glowBlur).toBe(0);
    expect(settings.cursor.glowOpacity).toBe(0);
    expect(settings.cursor.gradientStops).toEqual([
      '#123',
      'rgb(10, 20, 30)',
      ...Array.from({ length: 11 }, () => '#abcdef'),
    ]);
  });

  it('sanitizes settings again at the payload boundary', () => {
    const unsafeSettings = normalizeRuntimeSettings({
      cursor: {
        gradientStops: ['#111', '#222'],
      },
    });
    unsafeSettings.cursor.gradientStops = ['#111', '</style><script>alert(1)</script>'];
    unsafeSettings.cursor.customRules = ['div.cursor { width: 3px; }', '@import "bad.css";'];

    const css = buildRuntimeCss(unsafeSettings, realCursorAssets);

    expect(css).not.toMatch(/<\/style|<script|@import/i);
    expect(css).toContain('--woodfish-cursor-gradient: linear-gradient(180deg');
    expect(css).toContain('--woodfish-cursor-animation-duration: 8s');
    expect(css).toContain('div.cursor { width: 3px; }');
  });

  it('rejects obfuscated external loads and style-boundary escapes in custom CSS', () => {
    const safeRule = '.mtk1 { color: red; }';
    const settings = normalizeRuntimeSettings({
      syntaxGradient: {
        customRules: [
          safeRule,
          String.raw`.mtk2 { background: u\72l(https://example.com/a.png); }`,
          '.mtk3 { background: u/**/rl(https://example.com/b.png); }',
          '@im/**/port "https://example.com/a.css";',
          String.raw`</st\79le><script>alert(1)</script>`,
          '.mtk4 { background-image: -webkit-image-set("https://example.com/c.png" 1x); }',
          String.raw`.mtk5 { background-image: image("h\74tps://example.com/d.png"); }`,
        ],
      },
    });

    expect(settings.syntaxGradient.customRules).toEqual([safeRule]);
    expect(buildRuntimeCss(settings, realCursorAssets)).not.toMatch(
      /example\.com|<\/style|<script|@import|url\s*\(/i
    );
  });

  it('provides static cursor and tab styling for reduced-motion users', () => {
    const tabBar = fs.readFileSync(
      path.resolve(__dirname, '../../themes/shared/tab-bar.css'),
      'utf-8'
    );
    const css = buildRuntimeCss(
      normalizeRuntimeSettings({
        cursor: { enabled: true },
      }),
      { ...realCursorAssets, tabBar }
    );

    expect(css.match(/@media \(prefers-reduced-motion: reduce\)/g)?.length).toBeGreaterThanOrEqual(
      3
    );
    expect(css).toMatch(/\.monaco-editor \.cursor::before\s*\{[\s\S]*?animation: none !important;/);
    expect(css).toMatch(/\.monaco-editor \.cursor::after\s*\{[\s\S]*?animation: none !important;/);
    expect(css).toMatch(
      /\.tabs-container > \.tab\.active::after\s*\{[\s\S]*?animation: none !important;/
    );
    expect(css).toContain('height: 100% !important;');
    expect(css).toContain('background-size: 100% 100% !important;');
  });

  it('keeps the active tab top gradient bar below editor suggest and hover popups', () => {
    const tabBar = fs.readFileSync(
      path.resolve(__dirname, '../../themes/shared/tab-bar.css'),
      'utf-8'
    );
    const match = tabBar.match(
      /\.tabs-container > \.tab\.active::after\s*\{[\s\S]*?z-index:\s*(\d+)\s*!important;/
    );

    expect(match).not.toBeNull();
    const zIndex = Number(match![1]);
    // VS Code native .tab-border-top-container is z-index 6; Sash is 35, SuggestWidget is 40, Hover is 50.
    expect(zIndex).toBeGreaterThanOrEqual(1);
    expect(zIndex).toBeLessThan(35);
  });
});
