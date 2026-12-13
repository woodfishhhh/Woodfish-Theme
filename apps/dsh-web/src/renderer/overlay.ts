import { EffectValues, WoodfishPalette, findGradientPreset } from '@woodfish/theme-core';
import {
  EffectSource,
  EffectStatus,
  GradientContext,
  PageController,
  TextGradientEngine,
  blurBackgroundImage,
  clearTextGradientMarks,
  createBackgroundLayer,
  createStyleManager,
  installController,
  startNativeCorners,
  startTextGradientEngine,
  uninstallController,
} from '@woodfish/renderer-runtime';
import { DSH_STYLE_NAMES, buildDshCss, buildPerformanceCss } from '../css';
import {
  DSH_ADAPTER_VERSION,
  DSH_BUILD_ID,
  DSH_CONTROLLER_KEY,
  DSH_DATASET,
  DSH_STYLE_ID_PREFIX,
} from '../protocol';
import {
  CODE_ROOT_SELECTOR,
  CODE_TOKEN_SELECTOR,
  DSH_SELECTORS,
  DshSelectorGroup,
} from '../selectors';
import {
  DSH_GRADIENT_BACKGROUND_ID,
  DshCoreView,
  DshSettings,
  composeDshCoreView,
  findDshPalette,
  normalizeDshSettings,
} from '../settings';
import { DshEffects, startDshEffects } from './effects';

export type SelectorReport = Record<DshSelectorGroup, number>;

export interface DshOverlayOptions {
  loadBackground?: (id: string) => Promise<Blob>;
  onPaletteChange?: (palette: DshSettings['palette']) => void;
}

export interface DshOverlayController extends PageController {
  build: string;
  update: (settings: unknown, effects?: unknown, userCss?: unknown) => void;
  previewEffect: (id: string, patch: Record<string, unknown>) => EffectValues | null;
  setUserCss: (css: string) => void;
  settings: () => DshSettings;
  effects: () => EffectStatus[];
  probe: () => SelectorReport;
  degraded: () => string[];
  dispose: () => void;
}

const ACCENT_VARIABLES = [
  '--dsw-alias-state-business-primary',
  '--dsw-alias-brand-primary-new-colorprimary-new-color',
];

const isDark = (): boolean => document.body?.hasAttribute('data-ds-dark-theme') ?? false;

function probeSelectors(): SelectorReport {
  const report = {} as SelectorReport;
  for (const [group, def] of Object.entries(DSH_SELECTORS)) {
    report[group as DshSelectorGroup] = document.querySelectorAll(def.selectors.join(', ')).length;
  }
  return report;
}

function missingAlwaysPresentGroups(): string[] {
  const report = probeSelectors();
  return Object.entries(DSH_SELECTORS)
    .filter(([g, d]) => d.alwaysPresent && report[g as DshSelectorGroup] === 0)
    .map(([g]) => g);
}

function themeSignature(helpers: { tokenPaletteSignature: () => string }): string {
  const style = getComputedStyle(document.body ?? document.documentElement);
  return `${isDark() ? 'dark' : 'light'}|${style.getPropertyValue('--dsw-alias-state-business-primary')}|${style.getPropertyValue('--dsw-alias-bg-base')}|${style.getPropertyValue('--shiki-token-keyword')}|${helpers.tokenPaletteSignature()}`;
}

function readEffects(input: unknown): EffectSource[] | null {
  if (!Array.isArray(input)) return null;
  return input.filter(
    (e): e is EffectSource =>
      e !== null &&
      typeof e === 'object' &&
      typeof (e as EffectSource).id === 'string' &&
      typeof (e as EffectSource).hash === 'string' &&
      typeof (e as EffectSource).manifest === 'object' &&
      typeof (e as EffectSource).values === 'object'
  );
}

export function startDshOverlay(
  input: unknown,
  effectsInput?: unknown,
  userCssInput?: unknown,
  options: DshOverlayOptions = {}
): DshOverlayController {
  let settings = normalizeDshSettings(input);
  const styles = createStyleManager({
    idPrefix: DSH_STYLE_ID_PREFIX,
    container: () => document.head ?? document.documentElement,
  });
  const backgroundLayer = createBackgroundLayer(styles);
  const core: Record<'code-gradient' | 'background' | 'squircle-corners', EffectValues | null> = {
    'squircle-corners': null,
    'code-gradient': null,
    background: null,
  };
  let view: DshCoreView = composeDshCoreView(settings, core);
  let codeEngine: TextGradientEngine | null = null;
  let stopNativeCorners: (() => void) | null = null;
  let applyingEffects = false;
  let degradedTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let resizeTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let lastPaletteKey = '';
  let lastCodeParamsKey = '';
  let lastCodeThemeKey = '';
  let disposed = false;
  let effects: DshEffects | null = null;

  const activePalette = (): WoodfishPalette | null => {
    const slug = settings.palette[isDark() ? 'dark' : 'light'];
    return slug === null ? null : (findDshPalette(slug) ?? null);
  };

  function gradientContext(): GradientContext {
    const palette = activePalette();
    if (palette) {
      return {
        background: palette.ui.bg,
        foreground: palette.ui.fg,
        preset: findGradientPreset(palette.slug),
      };
    }
    const style = getComputedStyle(document.body);
    return {
      background: style.getPropertyValue('--dsw-alias-bg-base').trim() || null,
      foreground: style.color || null,
      preset: null,
    };
  }

  function applyBackgroundImage(): void {
    const bg = view.background;
    const loader = options.loadBackground;
    if (!bg.enabled || view.backgroundImage === DSH_GRADIENT_BACKGROUND_ID || !loader) {
      const none = (): Promise<Blob> => Promise.reject(new Error('none'));
      backgroundLayer.show(null, none, none).catch(() => undefined);
      return;
    }
    const id = view.backgroundImage;
    backgroundLayer
      .show(
        `${id}|${bg.blur}|${bg.saturate}|${bg.size}|${window.innerWidth}x${window.innerHeight}`,
        () => loader(id),
        (blob) =>
          blurBackgroundImage(blob, bg, { width: window.innerWidth, height: window.innerHeight })
      )
      .catch(() => undefined);
  }

  function applyCore(): void {
    view = composeDshCoreView(settings, core);
    if (view.performanceMode === 'performance') {
      document.documentElement.dataset.woodfishPerf = 'performance';
    } else {
      delete document.documentElement.dataset.woodfishPerf;
    }
    const css = buildDshCss(view);
    for (const name of DSH_STYLE_NAMES) styles.upsert(name, css[name]);
    styles.upsert('performance', buildPerformanceCss(view.performanceMode));
    const wantCorners = view.squircleCorners.enabled && view.squircleCorners.scanHardcoded;
    if (wantCorners && !stopNativeCorners) stopNativeCorners = startNativeCorners();
    else if (!wantCorners && stopNativeCorners) {
      stopNativeCorners();
      stopNativeCorners = null;
    }
    applyBackgroundImage();

    const wantCode = view.codeGradient.enabled || view.codeGlow.enabled;
    const paramsKey = `${view.codeGradient.hueShift}|${view.codeGradient.lightnessDelta}|${view.codeGradient.neutralChroma}`;
    const themeKey = `${settings.palette.dark ?? ''}|${settings.palette.light ?? ''}`;
    if (wantCode && !codeEngine) {
      codeEngine = startTextGradientEngine({
        tokenSelector: CODE_TOKEN_SELECTOR,
        rootSelector: CODE_ROOT_SELECTOR,
        gradientContext,
        params: {
          hueShift: view.codeGradient.hueShift,
          lightnessDelta: view.codeGradient.lightnessDelta,
          neutralChroma: view.codeGradient.neutralChroma,
        },
        accentVariables: ACCENT_VARIABLES,
        themeAttributes: ['data-ds-dark-theme', 'data-ds-theme-source', 'class'],
        themeSignature,
      });
      lastCodeParamsKey = paramsKey;
      lastCodeThemeKey = themeKey;
    } else if (wantCode && codeEngine) {
      if (paramsKey !== lastCodeParamsKey) {
        lastCodeParamsKey = paramsKey;
        lastCodeThemeKey = themeKey;
        codeEngine.update(view.codeGradient);
      } else if (themeKey !== lastCodeThemeKey) {
        lastCodeThemeKey = themeKey;
        codeEngine.refresh();
      }
    } else if (!wantCode && codeEngine) {
      codeEngine.dispose();
      codeEngine = null;
      lastCodeParamsKey = lastCodeThemeKey = '';
    }
    if (!codeEngine) clearTextGradientMarks();

    if (themeKey !== lastPaletteKey) {
      lastPaletteKey = themeKey;
      options.onPaletteChange?.({ ...settings.palette });
    }
  }

  function applyEffects(list: EffectSource[]): void {
    applyingEffects = true;
    try {
      effects?.host.apply(list);
    } finally {
      applyingEffects = false;
    }
  }

  const onResize = (): void => {
    if (!view.background.enabled || view.backgroundImage === DSH_GRADIENT_BACKGROUND_ID) return;
    if (resizeTimer !== null) globalThis.clearTimeout(resizeTimer);
    resizeTimer = globalThis.setTimeout(() => {
      resizeTimer = null;
      if (!disposed) applyBackgroundImage();
    }, 200);
  };

  const controller: DshOverlayController = {
    version: DSH_ADAPTER_VERSION,
    build: DSH_BUILD_ID,
    update(next, nextEffects, userCss): void {
      if (disposed) return;
      settings = normalizeDshSettings(next);
      const css = userCss ?? settings.userCss;
      if (typeof css === 'string') effects?.host.setUserCss(css);
      const list = readEffects(nextEffects);
      if (list) applyEffects(list);
      applyCore();
      effects?.host.themeChanged();
    },
    previewEffect: (id, patch) => (disposed || !effects ? null : effects.host.preview(id, patch)),
    setUserCss(css): void {
      if (disposed) return;
      settings = { ...settings, userCss: css };
      effects?.host.setUserCss(css);
    },
    settings: () => normalizeDshSettings(settings),
    effects: () => effects?.host.status() ?? [],
    probe: probeSelectors,
    degraded: missingAlwaysPresentGroups,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      const steps: Array<() => void> = [
        (): void => {
          if (degradedTimer !== null) globalThis.clearTimeout(degradedTimer);
        },
        (): void => {
          if (resizeTimer !== null) globalThis.clearTimeout(resizeTimer);
        },
        (): void => window.removeEventListener('resize', onResize),
        (): void => stopNativeCorners?.(),
        (): void => effects?.dispose(),
        (): void => backgroundLayer.dispose(),
        (): void => codeEngine?.dispose(),
        (): void => clearTextGradientMarks(),
        (): void => styles.removeAll(),
        (): void => {
          delete document.documentElement.dataset[DSH_DATASET.active];
          delete document.documentElement.dataset[DSH_DATASET.degraded];
          delete document.documentElement.dataset.woodfishPerf;
        },
      ];
      for (const step of steps) {
        try {
          step();
        } catch {
          // Best effort cleanup.
        }
      }
      stopNativeCorners = codeEngine = effects = null;
      uninstallController(DSH_CONTROLLER_KEY, controller);
    },
  };

  effects = startDshEffects({
    settings: () => settings,
    idPrefix: `${DSH_STYLE_ID_PREFIX}fx-`,
    core(name, values): void {
      if (name === 'code-gradient' || name === 'background' || name === 'squircle-corners') {
        core[name] = values;
        if (!applyingEffects) applyCore();
      }
    },
    onError: (): void => undefined,
  });
  window.addEventListener('resize', onResize, { passive: true });
  const initialCss = userCssInput ?? settings.userCss;
  if (typeof initialCss === 'string') effects.host.setUserCss(initialCss);
  applyEffects(readEffects(effectsInput) ?? []);
  applyCore();
  document.documentElement.dataset[DSH_DATASET.active] = DSH_ADAPTER_VERSION;
  degradedTimer = globalThis.setTimeout(() => {
    degradedTimer = null;
    const missing = missingAlwaysPresentGroups();
    if (!missing.length) delete document.documentElement.dataset[DSH_DATASET.degraded];
    else document.documentElement.dataset[DSH_DATASET.degraded] = missing.join(',');
  }, 4000);
  return installController(DSH_CONTROLLER_KEY, controller);
}
