import {
  EffectValues,
  WoodfishPalette,
  defaultEffectValues,
  findGradientPreset,
  normalizeEffectValues,
  patchEffectValues,
} from '@woodfish/theme-core';
import {
  EffectSource,
  EffectStatus,
  GradientContext,
  PageController,
  StyleManager,
  TextGradientEngine,
  base64ToBlob,
  blobToBase64,
  clearTextGradientMarks,
  createStyleManager,
  installController,
  resizeBackgroundImage,
  startNativeCorners,
  startTextGradientEngine,
  uninstallController,
} from '@woodfish/renderer-runtime';
import { CODEX_STYLE_NAMES, buildCodexCss, buildDiffCss, buildPerformanceCss } from '../css';
import { SETTINGS_PANEL_CSS, SMOOTH_SETTINGS_PANEL_CSS } from '../css/settingsPanel';
import {
  CODEX_ADAPTER_VERSION,
  CODEX_BUILD_ID,
  CODEX_CONTROLLER_KEY,
  CODEX_DATASET,
  CODEX_KEEP_BACKGROUND_RENDERING_KEY,
  CODEX_LOG_BINDING,
  CODEX_PLUS_NODE_ATTRIBUTE,
  CODEX_PLUS_STYLE_ID_PREFIX,
  CODEX_RELOAD_BINDING,
  CODEX_SETTINGS_BINDING,
  CODEX_STYLE_ID_PREFIX,
  CODEX_USERSCRIPT_STORAGE_KEY,
  CodexOverlaySource,
} from '../protocol';
import {
  CODE_ROOT_SELECTOR,
  CODE_TOKEN_SELECTOR,
  CODEX_SELECTORS,
  CodexSelectorGroup,
} from '../selectors';
import {
  CodexCoreView,
  CodexSettings,
  CodexSettingsPatch,
  applyCodexSettingsPatch,
  composeCodexCoreView,
  findCodexPalette,
  normalizeCodexSettings,
} from '../settings';
import { createBackgroundStore } from './background';
import { createCodexBackgroundLayer } from './backgroundLayer';
import { DIFF_TOKEN_SELECTOR, isDiffToken, mapDiffColor, startDiffDecorator } from './diffs';
import { CodexEffects, startCodexEffects } from './effects';
import { startSettingsPanel } from './settingsPanel';

export type SelectorReport = Record<CodexSelectorGroup, number>;

export interface CodexOverlayController extends PageController {
  source: CodexOverlaySource;
  build: string;
  update: (settings: unknown, effects?: unknown, reload?: unknown, userCss?: unknown) => void;
  settings: () => CodexSettings;
  effects: () => EffectStatus[];
  probe: () => SelectorReport;
  degraded: () => string[];
  backgroundReply: (nonce: string, reply: unknown) => void;
  backgroundFile: (nonce: string) => File | HTMLInputElement | undefined;
  fallbackVideoBackground: (backgroundId: string) => void;
  resizeBackground: (base64: string, type: string) => Promise<string>;
  dispose: () => void;
}

const ACCENT_VARIABLES = ['--app-color-text-accent', '--app-color-border-focus'];
const PANEL_FOOTNOTE: Readonly<Record<CodexOverlaySource, string>> = {
  cdp: '由 Woodfish 注入提供：主题和背景图片存在 %APPDATA%\\Woodfish\\codex.json，效果参数存在各效果文件夹的 params.json，所有 Codex 窗口同步。',
  userscript:
    '由 Woodfish 的 Codex++ 用户脚本提供，改动保存在本机的 Codex 中；效果文件改了之后需要重新运行 woodfish codex install-userscript。',
};

type Loose = Record<string, unknown>;

function probeSelectors(): SelectorReport {
  const report = {} as SelectorReport;
  for (const [group, def] of Object.entries(CODEX_SELECTORS)) {
    report[group as CodexSelectorGroup] = document.querySelectorAll(
      def.selectors.join(', ')
    ).length;
  }
  return report;
}

function missingAlwaysPresentGroups(report: SelectorReport): string[] {
  return Object.entries(CODEX_SELECTORS)
    .filter(([g, d]) => d.alwaysPresent && report[g as CodexSelectorGroup] === 0)
    .map(([g]) => g);
}

function themeSignature(helpers: { tokenPaletteSignature: () => string }): string {
  const style = getComputedStyle(document.documentElement);
  return `${document.documentElement.getAttribute('data-theme') ?? ''}|${style.getPropertyValue('--app-color-text-accent')}|${style.getPropertyValue('--app-color-background-surface')}|${style.getPropertyValue('--color-codex-syntax-keyword')}|${helpers.tokenPaletteSignature()}`;
}

export function readStoredPatch(): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(CODEX_USERSCRIPT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function mergePatches(base: unknown, patch: CodexSettingsPatch): CodexSettingsPatch {
  const merged: CodexSettingsPatch =
    base !== null && typeof base === 'object' ? { ...(base as CodexSettingsPatch) } : {};
  if (patch.palette) merged.palette = { ...merged.palette, ...patch.palette };
  if (patch.fontPreset !== undefined) merged.fontPreset = patch.fontPreset;
  if (patch.performanceMode !== undefined) merged.performanceMode = patch.performanceMode;
  if (patch.backgroundImage !== undefined) merged.backgroundImage = patch.backgroundImage;
  if (patch.workshopEnabled !== undefined) merged.workshopEnabled = patch.workshopEnabled;
  if (patch.pauseVideoWhenUnfocused !== undefined) {
    merged.pauseVideoWhenUnfocused = patch.pauseVideoWhenUnfocused;
  }
  for (const id of patch.reset ?? []) {
    merged.reset = [...new Set([...(merged.reset ?? []), id])];
    if (merged.effects) delete merged.effects[id];
  }
  for (const [id, values] of Object.entries(patch.effects ?? {})) {
    merged.effects = { ...merged.effects, [id]: { ...merged.effects?.[id], ...values } };
  }
  return merged;
}

export function applyStoredEffects(effects: unknown, patch: unknown): unknown {
  if (!Array.isArray(effects) || patch === null || typeof patch !== 'object') return effects;
  const stored = patch as CodexSettingsPatch;
  return effects.map((entry: unknown) => {
    const source = entry as EffectSource;
    if (!source || typeof source.id !== 'string' || !source.manifest) return entry;
    const values = stored.reset?.includes(source.id)
      ? defaultEffectValues(source.manifest)
      : source.values;
    const change = stored.effects?.[source.id];
    return change
      ? { ...source, values: patchEffectValues(source.manifest, values, change) }
      : { ...source, values };
  });
}

function binding(name: string): ((payload: string) => void) | null {
  const fn = (globalThis as unknown as Loose)[name];
  return typeof fn === 'function' ? (fn as (payload: string) => void) : null;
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

function createStyles(source: CodexOverlaySource): StyleManager {
  const head = (): ParentNode => document.head ?? document.documentElement;
  return source === 'userscript'
    ? createStyleManager({
        idPrefix: CODEX_PLUS_STYLE_ID_PREFIX,
        nodeAttributes: { [CODEX_PLUS_NODE_ATTRIBUTE]: 'woodfish' },
        container: head,
      })
    : createStyleManager({ idPrefix: CODEX_STYLE_ID_PREFIX, container: head });
}

export function startCodexOverlay(
  input: unknown,
  source: CodexOverlaySource,
  effectsInput?: unknown,
  reloadInput?: unknown,
  userCssInput?: unknown
): CodexOverlayController {
  let settings = normalizeCodexSettings(input);
  const styles = createStyles(source);
  const ownership: Readonly<Record<string, string>> =
    source === 'userscript' ? { [CODEX_PLUS_NODE_ATTRIBUTE]: 'woodfish' } : {};
  const diffs = startDiffDecorator(ownership);
  const backgrounds = createBackgroundStore(source);
  const host = globalThis as unknown as Record<string, unknown>;
  const backgroundLayer = createCodexBackgroundLayer(
    styles,
    backgrounds,
    (reason) => {
      binding(CODEX_LOG_BINDING)?.(
        JSON.stringify({ id: 'background', message: `${reason}，已回退到静态背景` })
      );
    },
    host[CODEX_KEEP_BACKGROUND_RENDERING_KEY] !== true
  );
  const core: Record<'code-gradient' | 'background' | 'squircle-corners', EffectValues | null> = {
    'squircle-corners': null,
    'code-gradient': null,
    background: null,
  };
  let view: CodexCoreView = composeCodexCoreView(settings, core);
  let codeEngine: TextGradientEngine | null = null;
  let diffEngine: TextGradientEngine | null = null;
  let stopCorners: (() => void) | undefined;
  let lastCodeParamsKey = '';
  let lastCodeThemeKey = '';
  let applyingEffects = false;
  let reloadToken = reloadInput;
  let degradedTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let degradedChecks = 0;
  let disposed = false;
  let saveTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let pendingPatch: CodexSettingsPatch = {};
  let panel: ReturnType<typeof startSettingsPanel> | null = null;
  let effects: CodexEffects | null = null;
  let currentUserCss = typeof userCssInput === 'string' ? userCssInput : '';
  const effectMeta = new Map<string, { hash: string; manifest: string; error?: string }>();

  const activePalette = (): WoodfishPalette | null => {
    const slug =
      settings.palette[
        document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
      ];
    return slug ? findCodexPalette(slug) : null;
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
    const style = getComputedStyle(document.documentElement);
    return {
      background: style.getPropertyValue('--app-color-background-surface').trim() || null,
      foreground: getComputedStyle(document.body).color || null,
      preset: null,
    };
  }

  function applyCore(): void {
    backgrounds.setWorkshopEnabled?.(settings.workshopEnabled);
    view = composeCodexCoreView(settings, core);
    if (view.performanceMode === 'performance') {
      document.documentElement.dataset.woodfishPerf = 'performance';
    } else {
      delete document.documentElement.dataset.woodfishPerf;
    }
    styles.upsert(
      'settings',
      view.squircleCorners.enabled ? SMOOTH_SETTINGS_PANEL_CSS : SETTINGS_PANEL_CSS
    );
    const wantCorners = view.squircleCorners.enabled && view.squircleCorners.scanHardcoded;
    if (wantCorners && !stopCorners) stopCorners = startNativeCorners();
    else if (!wantCorners && stopCorners) {
      stopCorners();
      stopCorners = undefined;
    }
    const css = buildCodexCss(view);
    for (const name of CODEX_STYLE_NAMES) styles.upsert(name, css[name]);
    styles.upsert('performance', buildPerformanceCss(view.performanceMode));
    diffs.setCss(buildDiffCss(view));

    void backgroundLayer.show(view.background).catch(() => undefined);

    const wantCode = view.codeGradient.enabled || view.codeGlow.enabled;
    const paramsKey = `${view.codeGradient.hueShift}|${view.codeGradient.lightnessDelta}|${view.codeGradient.neutralChroma}`;
    const themeKey = `${settings.palette.dark ?? ''}|${settings.palette.light ?? ''}`;
    if (wantCode && !codeEngine) {
      const common = {
        params: {
          hueShift: view.codeGradient.hueShift,
          lightnessDelta: view.codeGradient.lightnessDelta,
          neutralChroma: view.codeGradient.neutralChroma,
        },
        gradientContext,
        accentVariables: ACCENT_VARIABLES,
        themeAttributes: ['data-theme', 'class'] as const,
        themeSignature,
      };
      codeEngine = startTextGradientEngine({
        ...common,
        tokenSelector: CODE_TOKEN_SELECTOR,
        rootSelector: CODE_ROOT_SELECTOR,
        acceptToken: (t) =>
          t.closest('[data-codex-composer-root], [contenteditable="true"]') === null,
      });
      diffEngine = startTextGradientEngine({
        ...common,
        tokenSelector: DIFF_TOKEN_SELECTOR,
        rootSelector: CODEX_SELECTORS.diff.selectors.join(', '),
        observeDocument: false,
        acceptToken: isDiffToken,
        mapColor: (c) => mapDiffColor(c, activePalette()),
      });
      diffs.setEngine(diffEngine);
      lastCodeParamsKey = paramsKey;
      lastCodeThemeKey = themeKey;
    } else if (wantCode && codeEngine) {
      if (paramsKey !== lastCodeParamsKey) {
        lastCodeParamsKey = paramsKey;
        lastCodeThemeKey = themeKey;
        codeEngine.update(view.codeGradient);
        diffEngine?.update(view.codeGradient);
      } else if (themeKey !== lastCodeThemeKey) {
        lastCodeThemeKey = themeKey;
        codeEngine.refresh();
        diffEngine?.refresh();
      }
    } else if (!wantCode && codeEngine) {
      codeEngine.dispose();
      diffEngine?.dispose();
      codeEngine = diffEngine = null;
      diffs.setEngine(null);
      lastCodeParamsKey = lastCodeThemeKey = '';
    }
    if (!codeEngine) clearTextGradientMarks();
  }

  function effectsListChanged(list: readonly EffectSource[]): boolean {
    const current = effects?.host.status() ?? [];
    if (list.length !== effectMeta.size || list.length !== current.length) return true;
    const byId = new Map(current.map((s) => [s.id, s]));
    for (const s of list) {
      const meta = effectMeta.get(s.id);
      const st = byId.get(s.id);
      if (
        !meta ||
        !st ||
        meta.hash !== s.hash ||
        meta.error !== s.error ||
        meta.manifest !== JSON.stringify(s.manifest)
      ) {
        return true;
      }
      const nextVals = normalizeEffectValues(s.manifest, s.values);
      const keys = Object.keys(nextVals);
      if (
        keys.length !== Object.keys(st.values).length ||
        keys.some((k) => nextVals[k] !== st.values[k])
      ) {
        return true;
      }
    }
    return false;
  }

  function applyEffects(list: EffectSource[]): void {
    if (!effects) return;
    effectMeta.clear();
    for (const e of list)
      effectMeta.set(e.id, { hash: e.hash, manifest: JSON.stringify(e.manifest), error: e.error });
    applyingEffects = true;
    try {
      effects.host.apply(list);
    } finally {
      applyingEffects = false;
    }
  }

  function flushSave(): void {
    if (saveTimer !== null) {
      globalThis.clearTimeout(saveTimer);
      saveTimer = null;
    }
    const patch = pendingPatch;
    pendingPatch = {};
    if (!Object.keys(patch).length) return;
    if (source === 'cdp') return void binding(CODEX_SETTINGS_BINDING)?.(JSON.stringify(patch));
    try {
      globalThis.localStorage?.setItem(
        CODEX_USERSCRIPT_STORAGE_KEY,
        JSON.stringify(mergePatches(readStoredPatch(), patch))
      );
    } catch {
      // Storage unavailable.
    }
  }

  function persist(patch: CodexSettingsPatch): void {
    pendingPatch = mergePatches(pendingPatch, patch);
    if (saveTimer !== null) globalThis.clearTimeout(saveTimer);
    saveTimer = globalThis.setTimeout(flushSave, 300);
  }

  function ask(action: 'reload' | 'open-user-css' | 'reset-user-css'): boolean {
    const call = binding(CODEX_RELOAD_BINDING);
    if (!call) {
      panel?.say('没有连上 Woodfish 监视进程');
      return false;
    }
    call(action);
    return true;
  }

  const reload =
    source === 'cdp'
      ? (): void => {
          flushSave();
          ask('reload');
        }
      : null;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyR') {
      e.preventDefault();
      e.stopPropagation();
      reload?.();
    }
  };

  function markDegraded(): void {
    degradedTimer = null;
    degradedChecks += 1;
    const missing = missingAlwaysPresentGroups(probeSelectors());
    if (!missing.length) {
      delete document.documentElement.dataset[CODEX_DATASET.degraded];
      return;
    }
    document.documentElement.dataset[CODEX_DATASET.degraded] = missing.join(',');
    if (degradedChecks < 12) degradedTimer = globalThis.setTimeout(markDegraded, 5000);
  }

  const controller: CodexOverlayController = {
    version: CODEX_ADAPTER_VERSION,
    source,
    build: CODEX_BUILD_ID,
    update(next, nextEffects, reloadVal, userCss): void {
      if (disposed) return;
      const draft = saveTimer !== null || Object.keys(pendingPatch).length > 0;
      const incoming = normalizeCodexSettings(next);
      const nextSettings = draft ? applyCodexSettingsPatch(incoming, pendingPatch) : incoming;
      const settingsChanged = JSON.stringify(nextSettings) !== JSON.stringify(settings);
      const userCssChanged = typeof userCss === 'string' && userCss !== currentUserCss;
      const rawList = readEffects(nextEffects);
      const reloaded = Boolean(rawList && reloadVal !== reloadToken);
      const effectiveList =
        rawList && draft ? (applyStoredEffects(rawList, pendingPatch) as EffectSource[]) : rawList;
      const effectsChanged = effectiveList !== null && effectsListChanged(effectiveList);
      if (!reloaded && !settingsChanged && !userCssChanged && !effectsChanged) return;
      settings = nextSettings;
      if (typeof userCss === 'string') {
        currentUserCss = userCss;
        effects?.host.setUserCss(userCss);
      }
      if (effectiveList && reloaded) {
        reloadToken = reloadVal;
        applyEffects([]);
      }
      if (effectiveList && (reloaded || effectsChanged)) applyEffects(effectiveList);
      applyCore();
      effects?.host.themeChanged();
      panel?.refresh();
      if (reloaded || userCssChanged || (effectiveList && effectsChanged)) {
        const failed = effects?.host.status().filter((s) => s.state === 'failed') ?? [];
        panel?.say(
          failed.length
            ? `已刷新；${failed.length} 个效果加载失败：${failed.map((s) => s.id).join('、')}`
            : '已刷新'
        );
      }
    },
    settings: () => normalizeCodexSettings(settings),
    effects: () => effects?.host.status() ?? [],
    probe: probeSelectors,
    degraded: () => missingAlwaysPresentGroups(probeSelectors()),
    backgroundReply: (nonce, reply) => backgrounds.reply(nonce, reply),
    backgroundFile: (nonce) => backgrounds.pendingFile?.(nonce),
    fallbackVideoBackground: backgroundLayer.fallbackVideo,
    resizeBackground: async (base64, type) =>
      blobToBase64(await resizeBackgroundImage(base64ToBlob(base64, type))),
    dispose(): void {
      if (disposed) return;
      flushSave();
      disposed = true;
      const steps: Array<() => void> = [
        (): void => {
          if (saveTimer !== null) globalThis.clearTimeout(saveTimer);
        },
        (): void => {
          if (degradedTimer !== null) globalThis.clearTimeout(degradedTimer);
        },
        (): void => document.removeEventListener('keydown', onKeyDown, true),
        (): void => stopCorners?.(),
        (): void => panel?.dispose(),
        (): void => effects?.dispose(),
        (): void => backgroundLayer.dispose(),
        (): void => backgrounds.dispose(),
        (): void => diffs.dispose(),
        (): void => diffEngine?.dispose(),
        (): void => codeEngine?.dispose(),
        (): void => clearTextGradientMarks(),
        (): void => styles.removeAll(),
        (): void => {
          const d = document.documentElement.dataset;
          delete d[CODEX_DATASET.active];
          delete d[CODEX_DATASET.source];
          delete d[CODEX_DATASET.degraded];
          delete d.woodfishPerf;
        },
      ];
      for (const step of steps) {
        try {
          step();
        } catch {
          // Continue cleanup.
        }
      }
      saveTimer = degradedTimer = null;
      codeEngine = diffEngine = null;
      uninstallController(CODEX_CONTROLLER_KEY, controller);
    },
  };

  effects = startCodexEffects({
    settings: () => settings,
    nodeAttributes: ownership,
    idPrefix: `${source === 'userscript' ? CODEX_PLUS_STYLE_ID_PREFIX : CODEX_STYLE_ID_PREFIX}fx-`,
    core(name, values): void {
      if (name === 'code-gradient' || name === 'background' || name === 'squircle-corners') {
        core[name] = values;
        if (!applyingEffects) applyCore();
      }
    },
    onError(id, message): void {
      binding(CODEX_LOG_BINDING)?.(JSON.stringify({ id, message }));
      panel?.refresh();
    },
  });
  if (typeof userCssInput === 'string') effects.host.setUserCss(userCssInput);
  applyEffects(readEffects(effectsInput) ?? []);
  applyCore();
  panel = startSettingsPanel({
    settings: () => settings,
    change(patch): void {
      settings = applyCodexSettingsPatch(settings, patch);
      persist(patch);
      // The watcher checks the persisted opt-in before servicing Workshop requests.
      if (patch.workshopEnabled !== undefined) flushSave();
      applyCore();
      effects?.host.themeChanged();
    },
    effects: {
      effects: () => effects?.host.status() ?? [],
      change(id, values): void {
        effects?.host.preview(id, values);
        persist({ effects: { [id]: values } });
        panel?.refresh();
      },
      reset(id): void {
        const statuses = effects?.host.status() ?? [];
        const ids = id === null ? statuses.map((s) => s.id) : [id];
        for (const t of statuses.filter((s) => ids.includes(s.id))) {
          effects?.host.preview(t.id, defaultEffectValues(t.manifest));
        }
        persist({ reset: ids });
        panel?.refresh();
      },
      reload,
      location: '%APPDATA%\\Woodfish\\effects',
      userCss:
        source === 'cdp'
          ? {
              open: (): boolean => ask('open-user-css'),
              reset: (): boolean => ask('reset-user-css'),
            }
          : null,
    },
    background: { store: backgrounds },
    footnote: PANEL_FOOTNOTE[source],
    nodeAttributes: ownership,
  });
  document.addEventListener('keydown', onKeyDown, true);
  document.documentElement.dataset[CODEX_DATASET.active] = CODEX_ADAPTER_VERSION;
  document.documentElement.dataset[CODEX_DATASET.source] = source;
  degradedTimer = globalThis.setTimeout(markDegraded, 4000);
  return installController(CODEX_CONTROLLER_KEY, controller);
}
