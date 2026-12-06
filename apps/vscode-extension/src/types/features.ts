import {
  BackgroundParams,
  DEFAULT_BACKGROUND,
  DEFAULT_CURSOR,
  DEFAULT_GLASS,
  DEFAULT_GLOW,
  DEFAULT_NATIVE_WINDOW,
  DEFAULT_TEXT_GRADIENT,
  EFFECT_INPUT_LIMITS,
  GLASS_MODES,
  GlassMode,
  NATIVE_MAC_VIBRANCY,
  NATIVE_WINDOWS_MATERIALS,
  NativeMacVibrancy,
  NativeWindowsMaterial,
  normalizeBackground,
  normalizeCursor,
  normalizeGlass,
  normalizeGlow,
  normalizeNativeWindow,
  normalizeTextGradient,
  sanitizeBoolean,
  sanitizeCustomCssRules,
  sanitizeEnum,
} from '@woodfish/theme-core';

export { GLASS_MODES, NATIVE_MAC_VIBRANCY, NATIVE_WINDOWS_MATERIALS };
export type { GlassMode, NativeMacVibrancy, NativeWindowsMaterial };

export type FeatureFlags = {
  syntaxGradient: boolean;
  glow: boolean;
  cursor: boolean;
  glass: boolean;
  squircleCorners: boolean;
};

export type RuntimeStatus = 'on' | 'paused' | 'off';
export type RuntimeStatusSnapshot = {
  state: RuntimeStatus;
  activeTheme: string;
  isWoodfishTheme: boolean;
  hasPayload: boolean;
};

export const OVERLAY_STYLES = ['modern', 'classic'] as const;
export type OverlayStyle = (typeof OVERLAY_STYLES)[number];
export type OverlaySettings = {
  enabled: boolean;
  style: OverlayStyle;
  hueShift: number;
  lightnessDelta: number;
  neutralChroma: number;
  angle: number;
};

export type SyntaxGradientSettings = { enabled: boolean; customRules: string[] };
export type GlowSettings = { enabled: boolean; intensity: number; customRules: string[] };
export type CursorSettings = {
  enabled: boolean;
  animationDuration: number;
  gradientStops: string[];
  borderRadius: number;
  glow: boolean;
  glowBlur: number;
  glowOpacity: number;
  customRules: string[];
};

export const GLASS_TARGET_KEYS = [
  'menu',
  'hover',
  'suggest',
  'quickInput',
  'notifications',
  'editorWidget',
  'dropdown',
  'breadcrumbPicker',
  'debugToolbar',
  'stickyScroll',
  'paneHeader',
  'dialog',
] as const;
export type GlassTargetKey = (typeof GLASS_TARGET_KEYS)[number];

export type NativeWindowSettings = {
  enabled: boolean;
  windowsMaterial: NativeWindowsMaterial;
  macVibrancy: NativeMacVibrancy;
  opacity: number;
};

export type GlassSettings = {
  enabled: boolean;
  mode: GlassMode;
  blur: number;
  saturate: number;
  opacity: number;
  noise: number;
  borderRadius: number;
  targets: GlassTargetKey[];
  animations: boolean;
  reveal: boolean;
  nativeWindow: NativeWindowSettings;
};

export type BackgroundSettings = { enabled: boolean; image: string } & BackgroundParams;
export const BACKGROUND_GRADIENT_IMAGE = 'gradient';
const BACKGROUND_FILE_NAME = /^[0-9a-f]{12}\.(?:webp|png|jpg)$/;

export const sanitizeBackgroundImage = (value: unknown): string =>
  typeof value === 'string' &&
  (value === BACKGROUND_GRADIENT_IMAGE || BACKGROUND_FILE_NAME.test(value))
    ? value
    : '';

export type RuntimeOptions = { fixChecksums: boolean };
export type EffectsSettings = { enabled: boolean };
export type CursorThemeDefaultKey = keyof Pick<
  CursorSettings,
  'animationDuration' | 'gradientStops' | 'borderRadius' | 'glowBlur' | 'glowOpacity'
>;
export type ThemeRuntimeExplicitSettings = {
  cursor: Partial<Record<CursorThemeDefaultKey, boolean>>;
};

export type ThemeRuntimeSettings = {
  overlay: OverlaySettings;
  syntaxGradient: SyntaxGradientSettings;
  glow: GlowSettings;
  cursor: CursorSettings;
  glass: GlassSettings;
  squircleCorners: { enabled: boolean };
  background: BackgroundSettings;
  effects: EffectsSettings;
  runtime: RuntimeOptions;
  explicitSettings?: ThemeRuntimeExplicitSettings;
};

export type PartialRuntimeSettings = {
  overlay?: Partial<OverlaySettings>;
  syntaxGradient?: Partial<SyntaxGradientSettings>;
  glow?: Partial<GlowSettings>;
  cursor?: Partial<CursorSettings>;
  squircleCorners?: { enabled?: boolean };
  glass?: Partial<Omit<GlassSettings, 'nativeWindow'>> & {
    nativeWindow?: Partial<NativeWindowSettings>;
  };
  background?: Partial<BackgroundSettings>;
  effects?: Partial<EffectsSettings>;
  runtime?: Partial<RuntimeOptions>;
  explicitSettings?: Partial<ThemeRuntimeExplicitSettings>;
};

export const RUNTIME_SETTING_LIMITS = EFFECT_INPUT_LIMITS;

export const DEFAULT_RUNTIME_SETTINGS: ThemeRuntimeSettings = {
  squircleCorners: { enabled: true },
  overlay: { enabled: true, style: 'modern', ...DEFAULT_TEXT_GRADIENT },
  syntaxGradient: { enabled: true, customRules: [] },
  glow: { enabled: true, intensity: DEFAULT_GLOW.intensity, customRules: [] },
  cursor: {
    enabled: true,
    animationDuration: DEFAULT_CURSOR.animationDuration,
    gradientStops: [...DEFAULT_CURSOR.gradientStops],
    borderRadius: DEFAULT_CURSOR.borderRadius,
    glow: true,
    glowBlur: DEFAULT_CURSOR.glowBlur,
    glowOpacity: DEFAULT_CURSOR.glowOpacity,
    customRules: [],
  },
  glass: {
    enabled: false,
    ...DEFAULT_GLASS,
    targets: [...GLASS_TARGET_KEYS],
    animations: true,
    reveal: true,
    nativeWindow: { enabled: false, ...DEFAULT_NATIVE_WINDOW },
  },
  background: {
    enabled: false,
    image: '',
    ...DEFAULT_BACKGROUND,
    fill: [...DEFAULT_BACKGROUND.fill],
  },
  effects: { enabled: true },
  runtime: { fixChecksums: true },
};

const ALLOWED_GLASS_TARGETS = new Set<string>(GLASS_TARGET_KEYS);
const sanitizeGlassTargets = (value: unknown, fallback: GlassTargetKey[]): GlassTargetKey[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (c): c is GlassTargetKey => typeof c === 'string' && ALLOWED_GLASS_TARGETS.has(c)
          )
        ),
      ]
    : [...fallback];

export function normalizeRuntimeSettings(
  partial: PartialRuntimeSettings = {}
): ThemeRuntimeSettings {
  const d = DEFAULT_RUNTIME_SETTINGS;
  const cursor = normalizeCursor(partial.cursor);
  const explicitSettings = partial.explicitSettings?.cursor
    ? { cursor: { ...partial.explicitSettings.cursor } }
    : undefined;
  return {
    overlay: {
      enabled: sanitizeBoolean(partial.overlay?.enabled, d.overlay.enabled),
      style: sanitizeEnum(partial.overlay?.style, OVERLAY_STYLES, d.overlay.style),
      ...normalizeTextGradient(partial.overlay),
    },
    syntaxGradient: {
      enabled: sanitizeBoolean(partial.syntaxGradient?.enabled, d.syntaxGradient.enabled),
      customRules: sanitizeCustomCssRules(partial.syntaxGradient?.customRules),
    },
    glow: {
      enabled: sanitizeBoolean(partial.glow?.enabled, d.glow.enabled),
      intensity: normalizeGlow(partial.glow).intensity,
      customRules: sanitizeCustomCssRules(partial.glow?.customRules),
    },
    cursor: {
      enabled: sanitizeBoolean(partial.cursor?.enabled, d.cursor.enabled),
      ...cursor,
      glow: sanitizeBoolean(partial.cursor?.glow, d.cursor.glow),
      customRules: sanitizeCustomCssRules(partial.cursor?.customRules),
    },
    glass: {
      enabled: sanitizeBoolean(partial.glass?.enabled, d.glass.enabled),
      ...normalizeGlass(partial.glass),
      targets: sanitizeGlassTargets(partial.glass?.targets, d.glass.targets),
      animations: sanitizeBoolean(partial.glass?.animations, d.glass.animations),
      reveal: sanitizeBoolean(partial.glass?.reveal, d.glass.reveal),
      nativeWindow: {
        enabled: sanitizeBoolean(
          partial.glass?.nativeWindow?.enabled,
          d.glass.nativeWindow.enabled
        ),
        ...normalizeNativeWindow(partial.glass?.nativeWindow),
      },
    },
    squircleCorners: {
      enabled: sanitizeBoolean(partial.squircleCorners?.enabled, d.squircleCorners.enabled),
    },
    background: {
      enabled: sanitizeBoolean(partial.background?.enabled, d.background.enabled),
      image: sanitizeBackgroundImage(partial.background?.image),
      ...normalizeBackground(partial.background),
    },
    effects: { enabled: sanitizeBoolean(partial.effects?.enabled, d.effects.enabled) },
    runtime: {
      fixChecksums: sanitizeBoolean(partial.runtime?.fixChecksums, d.runtime.fixChecksums),
    },
    ...(explicitSettings ? { explicitSettings } : {}),
  };
}

export const featureFlagsFromSettings = (s: ThemeRuntimeSettings): FeatureFlags => ({
  syntaxGradient: s.syntaxGradient.enabled,
  glow: s.glow.enabled,
  cursor: s.cursor.enabled,
  glass: s.glass.enabled,
  squircleCorners: s.squircleCorners.enabled,
});
