import { EffectSource, EffectStatus } from '@woodfish/renderer-runtime';
import {
  FontPresetId,
  PerformanceMode,
  defaultEffectValues,
  normalizeFontPreset,
  normalizePerformanceMode,
} from '@woodfish/theme-core';
import { DSH_BOOT_GLOBAL, DSH_SETTINGS_NAMESPACE, DshPersistedConfig } from '../protocol';
import {
  DEFAULT_DSH_SETTINGS,
  DshBackgroundId,
  DshEffectOverrides,
  DshMode,
  DshSettings,
  applyDshEffectOverrides,
  fromPersistedConfig,
  normalizeBackgroundId,
  normalizeDshSettings,
  toPersistedConfig,
} from '../settings';
import { DshOverlayController, startDshOverlay } from '../renderer/overlay';
import { DshBackgroundClient } from './backgrounds';
import {
  ConfigForm,
  DshBrowserGlobals,
  DshClientContext,
  DshThemePreference,
  SettingsPathOp,
} from './dshClientTypes';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface WoodfishUiSnapshot {
  readonly settings: DshSettings;
  readonly effects: readonly EffectStatus[];
  readonly appearance: DshThemePreference;
  readonly resolvedMode: 'light' | 'dark';
  readonly saveState: SaveState;
  readonly saveError: string | null;
  readonly revision: number;
}

const DEBOUNCE_MS = 180;
const PERSIST_KEYS: ReadonlyArray<keyof DshPersistedConfig> = [
  'paletteDark',
  'paletteLight',
  'backgroundImage',
  'fontPreset',
  'performanceMode',
  'customCss',
  'userCss',
  'effectsJson',
];

const readBootSettings = (): DshSettings => {
  const boot = (globalThis as unknown as DshBrowserGlobals)[DSH_BOOT_GLOBAL];
  return boot ? fromPersistedConfig(boot) : normalizeDshSettings(DEFAULT_DSH_SETTINGS);
};

const samePersisted = (a: DshPersistedConfig, b: DshPersistedConfig): boolean =>
  PERSIST_KEYS.every((k) => a[k] === b[k]);

const diffOps = (prev: DshPersistedConfig, next: DshPersistedConfig): readonly SettingsPathOp[] =>
  PERSIST_KEYS.filter((k) => prev[k] !== next[k]).map((k) => ({
    op: 'set',
    path: [k],
    value: next[k],
  }));

export class WoodfishClientRuntime {
  private readonly ctx: DshClientContext;
  private readonly baseEffects: readonly EffectSource[];
  private readonly form: ConfigForm<DshPersistedConfig>;
  private readonly overlay: DshOverlayController;
  private readonly listeners = new Set<() => void>();
  private readonly cleanups: Array<() => void> = [];

  private settings: DshSettings;
  private lastPersisted: DshPersistedConfig;
  private saveState: SaveState = 'idle';
  private saveError: string | null = null;
  private flushing = false;
  private draftVersion = 0;
  private attemptedVersion = 0;
  private flushTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private themeOverrideDispose: (() => void) | null = null;
  private revision = 0;
  private disposed = false;
  private snapshot: WoodfishUiSnapshot;

  constructor(
    ctx: DshClientContext,
    baseEffects: readonly EffectSource[],
    backgrounds: DshBackgroundClient
  ) {
    this.ctx = ctx;
    this.baseEffects = baseEffects;
    this.form = ctx.configForms.get<DshPersistedConfig>(DSH_SETTINGS_NAMESPACE);
    this.settings = readBootSettings();
    this.lastPersisted = toPersistedConfig(this.settings);
    this.overlay = startDshOverlay(
      this.settings,
      applyDshEffectOverrides(baseEffects, this.settings.effects),
      this.settings.userCss,
      {
        loadBackground: (id) => backgrounds.load(id),
        onPaletteChange: (palette) => this.syncThemeRuntime(palette),
      }
    );
    this.snapshot = this.buildSnapshot();
    this.cleanups.push(
      this.form.subscribe(() => this.adoptFromHost()),
      ctx.on('theme/change', () => this.publish())
    );
    this.adoptFromHost();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): WoodfishUiSnapshot => this.snapshot;

  setAppearance(preference: DshThemePreference): void {
    this.ctx.theme.setTheme(preference);
  }

  setPalette(mode: DshMode, slug: string | null): void {
    this.applyLocal(
      normalizeDshSettings({
        ...this.settings,
        palette: { ...this.settings.palette, [mode]: slug },
      }),
      true
    );
  }

  setBackgroundImage(id: DshBackgroundId): void {
    this.applyLocal(
      normalizeDshSettings({ ...this.settings, backgroundImage: normalizeBackgroundId(id) }),
      true
    );
  }

  setFontPreset(preset: FontPresetId): void {
    this.applyLocal(
      normalizeDshSettings({ ...this.settings, fontPreset: normalizeFontPreset(preset) }),
      true
    );
  }

  setPerformanceMode(mode: PerformanceMode): void {
    this.applyLocal(
      normalizeDshSettings({ ...this.settings, performanceMode: normalizePerformanceMode(mode) }),
      true
    );
  }

  setEffectParam(
    id: string,
    patch: Record<string, number | boolean | string>,
    immediate = false
  ): void {
    const updated = this.overlay.previewEffect(id, patch);
    if (!updated) return;
    const base = this.baseEffects.find((e) => e.id === id);
    const defaults = base ? defaultEffectValues(base.manifest) : null;
    const compact: Record<string, number | boolean | string> = {};
    for (const [k, v] of Object.entries(updated)) {
      if (!defaults || defaults[k] !== v) compact[k] = v;
    }
    const nextEffects: DshEffectOverrides = { ...this.settings.effects };
    if (Object.keys(compact).length) nextEffects[id] = compact;
    else delete nextEffects[id];
    this.settings = { ...this.settings, effects: nextEffects };
    this.publish();
    this.schedulePersist(immediate);
  }

  resetEffect(id: string): void {
    const base = this.baseEffects.find((e) => e.id === id);
    if (!base) return;
    this.overlay.previewEffect(id, defaultEffectValues(base.manifest));
    const nextEffects: DshEffectOverrides = { ...this.settings.effects };
    delete nextEffects[id];
    this.settings = { ...this.settings, effects: nextEffects };
    this.publish();
    this.schedulePersist(true);
  }

  resetAllEffects(): void {
    this.applyLocal(normalizeDshSettings({ ...this.settings, effects: {} }), true);
  }

  setUserCss(css: string, immediate = false): void {
    const clamped = css.slice(0, 64 * 1024);
    this.settings = { ...this.settings, userCss: clamped };
    this.overlay.setUserCss(clamped);
    this.publish();
    this.schedulePersist(immediate);
  }

  resetAll(): void {
    this.applyLocal(normalizeDshSettings(DEFAULT_DSH_SETTINGS), true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.flushTimer !== null) {
      globalThis.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    for (const fn of [...this.cleanups.splice(0), (): void => this.themeOverrideDispose?.()]) {
      try {
        fn();
      } catch {
        // Best-effort teardown.
      }
    }
    this.themeOverrideDispose = null;
    this.overlay.dispose();
    this.listeners.clear();
  }

  retryPersist(): void {
    if (this.disposed || this.saveState !== 'error') return;
    this.saveState = 'saving';
    this.saveError = null;
    this.publish();
    void this.flushPersist();
  }

  private applyLocal(next: DshSettings, immediate: boolean): void {
    this.settings = next;
    this.overlay.update(
      next,
      applyDshEffectOverrides(this.baseEffects, next.effects),
      next.userCss
    );
    this.publish();
    this.schedulePersist(immediate);
  }

  private syncThemeRuntime(palette: DshSettings['palette']): void {
    if (this.disposed) return;
    try {
      this.themeOverrideDispose = this.ctx.theme.overrideTokens(DSH_SETTINGS_NAMESPACE, {
        '--woodfish-theme-sync': {
          dark: palette.dark ?? 'default',
          light: palette.light ?? 'default',
        },
      });
    } catch {
      // ThemeRuntime may not be ready in minimal unit-test harnesses.
    }
  }

  private adoptFromHost(): void {
    if (
      this.disposed ||
      this.flushing ||
      this.flushTimer !== null ||
      this.saveState === 'error' ||
      this.attemptedVersion !== this.draftVersion
    ) {
      return;
    }
    const formState = this.form.getSnapshot();
    if (formState.status !== 'ready' || formState.value === undefined) return;
    const incoming = fromPersistedConfig(formState.value);
    const incomingFlat = toPersistedConfig(incoming);
    if (samePersisted(incomingFlat, toPersistedConfig(this.settings))) {
      this.lastPersisted = incomingFlat;
      return;
    }
    this.settings = incoming;
    this.lastPersisted = incomingFlat;
    this.overlay.update(
      incoming,
      applyDshEffectOverrides(this.baseEffects, incoming.effects),
      incoming.userCss
    );
    this.publish();
  }

  private schedulePersist(immediate: boolean): void {
    if (this.disposed) return;
    if (this.flushTimer !== null) {
      globalThis.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.draftVersion++;
    this.saveState = 'saving';
    this.saveError = null;
    this.publish();
    if (immediate) {
      void this.flushPersist();
      return;
    }
    this.flushTimer = globalThis.setTimeout(() => {
      this.flushTimer = null;
      void this.flushPersist();
    }, DEBOUNCE_MS);
  }

  private async flushPersist(): Promise<void> {
    if (this.disposed || this.flushing) return;
    this.flushing = true;
    this.attemptedVersion = this.draftVersion;
    const submitted = toPersistedConfig(this.settings);
    const ops = diffOps(this.lastPersisted, submitted);
    try {
      if (ops.length && !(await this.form.mutate(ops))) {
        throw new Error('设置未能保存到 dsh 宿主，请重试');
      }
      this.lastPersisted = submitted;
      this.saveError = null;
      this.saveState = 'saved';
    } catch (error) {
      this.saveState = 'error';
      this.saveError = error instanceof Error ? error.message : String(error);
    } finally {
      this.flushing = false;
      if (!this.disposed) {
        this.publish();
        if (this.flushTimer === null && this.draftVersion !== this.attemptedVersion) {
          void this.flushPersist();
        } else if (this.saveState === 'saved') {
          this.adoptFromHost();
        }
      }
    }
  }

  private buildSnapshot(): WoodfishUiSnapshot {
    const themeState = this.ctx.theme.getTheme();
    return Object.freeze({
      settings: this.settings,
      effects: this.overlay.effects(),
      appearance: themeState.preference,
      resolvedMode: themeState.active.colorScheme,
      saveState: this.saveState,
      saveError: this.saveError,
      revision: this.revision,
    });
  }

  private publish(): void {
    this.revision += 1;
    this.snapshot = this.buildSnapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // Never allow one UI subscriber to stall state propagation.
      }
    }
  }
}
