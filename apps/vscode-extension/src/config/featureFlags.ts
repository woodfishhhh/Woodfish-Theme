import * as vscode from 'vscode';
import {
  BACKGROUND_SETTING_KEYS,
  CONFIG_SECTION,
  CURSOR_SETTING_KEYS,
  EFFECTS_SETTING_KEYS,
  FEATURE_SETTING_KEYS,
  GLASS_SETTING_KEYS,
  GLOW_SETTING_KEYS,
  OVERLAY_SETTING_KEYS,
  RUNTIME_SETTING_KEYS,
  SYNTAX_SETTING_KEYS,
  WORKBENCH_SECTION,
} from '../constants/config';
import {
  DEFAULT_RUNTIME_SETTINGS,
  FeatureFlags,
  ThemeRuntimeSettings,
  featureFlagsFromSettings,
  normalizeRuntimeSettings,
} from '../types/features';

export type FeatureKey = keyof typeof FEATURE_SETTING_KEYS;

export function readRuntimeSettings(): ThemeRuntimeSettings {
  const root = vscode.workspace.getConfiguration();
  const d = DEFAULT_RUNTIME_SETTINGS;
  const get = <T>(key: string, fallback: T): T => root.get<T>(`${CONFIG_SECTION}.${key}`, fallback);
  const explicit = (key: string): boolean => {
    const i = root.inspect(`${CONFIG_SECTION}.${key}`);
    return Boolean(
      i &&
      [
        i.globalValue,
        i.workspaceValue,
        i.workspaceFolderValue,
        i.globalLanguageValue,
        i.workspaceLanguageValue,
        i.workspaceFolderLanguageValue,
      ].some((v) => v !== undefined)
    );
  };
  return normalizeRuntimeSettings({
    overlay: {
      enabled: get(OVERLAY_SETTING_KEYS.enabled, d.overlay.enabled),
      hueShift: get(OVERLAY_SETTING_KEYS.hueShift, d.overlay.hueShift),
      lightnessDelta: get(OVERLAY_SETTING_KEYS.lightnessDelta, d.overlay.lightnessDelta),
      neutralChroma: get(OVERLAY_SETTING_KEYS.neutralChroma, d.overlay.neutralChroma),
      angle: get(OVERLAY_SETTING_KEYS.angle, d.overlay.angle),
      style: get(OVERLAY_SETTING_KEYS.style, d.overlay.style),
    },
    syntaxGradient: {
      enabled: get(FEATURE_SETTING_KEYS.syntaxGradient, d.syntaxGradient.enabled),
      customRules: get(SYNTAX_SETTING_KEYS.customRules, d.syntaxGradient.customRules),
    },
    glow: {
      enabled: get(FEATURE_SETTING_KEYS.glow, d.glow.enabled),
      intensity: get(GLOW_SETTING_KEYS.intensity, d.glow.intensity),
      customRules: get(GLOW_SETTING_KEYS.customRules, d.glow.customRules),
    },
    cursor: {
      enabled: get(FEATURE_SETTING_KEYS.cursor, d.cursor.enabled),
      animationDuration: get(CURSOR_SETTING_KEYS.animationDuration, d.cursor.animationDuration),
      gradientStops: get(CURSOR_SETTING_KEYS.gradientStops, d.cursor.gradientStops),
      borderRadius: get(CURSOR_SETTING_KEYS.borderRadius, d.cursor.borderRadius),
      glow: get(CURSOR_SETTING_KEYS.glow, d.cursor.glow),
      glowBlur: get(CURSOR_SETTING_KEYS.glowBlur, d.cursor.glowBlur),
      glowOpacity: get(CURSOR_SETTING_KEYS.glowOpacity, d.cursor.glowOpacity),
      customRules: get(CURSOR_SETTING_KEYS.customRules, d.cursor.customRules),
    },
    squircleCorners: {
      enabled: get(FEATURE_SETTING_KEYS.squircleCorners, d.squircleCorners.enabled),
    },
    glass: {
      enabled: get(FEATURE_SETTING_KEYS.glass, d.glass.enabled),
      mode: get(GLASS_SETTING_KEYS.mode, d.glass.mode),
      blur: get(GLASS_SETTING_KEYS.blur, d.glass.blur),
      saturate: get(GLASS_SETTING_KEYS.saturate, d.glass.saturate),
      opacity: get(GLASS_SETTING_KEYS.opacity, d.glass.opacity),
      noise: get(GLASS_SETTING_KEYS.noise, d.glass.noise),
      borderRadius: get(GLASS_SETTING_KEYS.borderRadius, d.glass.borderRadius),
      targets: get(GLASS_SETTING_KEYS.targets, d.glass.targets),
      animations: get(GLASS_SETTING_KEYS.animations, d.glass.animations),
      reveal: get(GLASS_SETTING_KEYS.reveal, d.glass.reveal),
      nativeWindow: {
        enabled: get(GLASS_SETTING_KEYS.nativeWindowEnabled, d.glass.nativeWindow.enabled),
        windowsMaterial: get(
          GLASS_SETTING_KEYS.nativeWindowWindowsMaterial,
          d.glass.nativeWindow.windowsMaterial
        ),
        macVibrancy: get(
          GLASS_SETTING_KEYS.nativeWindowMacVibrancy,
          d.glass.nativeWindow.macVibrancy
        ),
        opacity: get(GLASS_SETTING_KEYS.nativeWindowOpacity, d.glass.nativeWindow.opacity),
      },
    },
    background: {
      enabled: get(BACKGROUND_SETTING_KEYS.enabled, d.background.enabled),
      image: get(BACKGROUND_SETTING_KEYS.image, d.background.image),
      opacity: get(BACKGROUND_SETTING_KEYS.opacity, d.background.opacity),
      blur: get(BACKGROUND_SETTING_KEYS.blur, d.background.blur),
      mask: get(BACKGROUND_SETTING_KEYS.mask, d.background.mask),
    },
    effects: { enabled: get(EFFECTS_SETTING_KEYS.enabled, d.effects.enabled) },
    runtime: { fixChecksums: get(RUNTIME_SETTING_KEYS.fixChecksums, d.runtime.fixChecksums) },
    explicitSettings: {
      cursor: {
        animationDuration: explicit(CURSOR_SETTING_KEYS.animationDuration),
        gradientStops: explicit(CURSOR_SETTING_KEYS.gradientStops),
        borderRadius: explicit(CURSOR_SETTING_KEYS.borderRadius),
        glowBlur: explicit(CURSOR_SETTING_KEYS.glowBlur),
        glowOpacity: explicit(CURSOR_SETTING_KEYS.glowOpacity),
      },
    },
  });
}

export const readFeatureFlags = (): FeatureFlags => featureFlagsFromSettings(readRuntimeSettings());

export async function setFeatureFlag(feature: FeatureKey, enabled: boolean): Promise<void> {
  await vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .update(FEATURE_SETTING_KEYS[feature], enabled, vscode.ConfigurationTarget.Global);
}

export async function setOverlayEnabled(enabled: boolean): Promise<void> {
  await vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .update(OVERLAY_SETTING_KEYS.enabled, enabled, vscode.ConfigurationTarget.Global);
}

export async function toggleFeatureFlag(feature: FeatureKey): Promise<boolean> {
  const next = !readFeatureFlags()[feature];
  await setFeatureFlag(feature, next);
  return next;
}

export const readCurrentColorTheme = (): string =>
  vscode.workspace.getConfiguration(WORKBENCH_SECTION).get<string>('colorTheme', '');

export const onThemeSettingsChanged = (handler: () => void): vscode.Disposable =>
  vscode.workspace.onDidChangeConfiguration((e) => {
    if (
      e.affectsConfiguration(CONFIG_SECTION) ||
      e.affectsConfiguration(`${WORKBENCH_SECTION}.colorTheme`)
    ) {
      handler();
    }
  });
