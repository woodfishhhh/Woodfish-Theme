import {
  BackgroundParams,
  EffectManifest,
  EffectValues,
  FontPresetId,
  GlowParams,
  PaletteTone,
  PerformanceMode,
  TextGradientParams,
  WOODFISH_PALETTES,
  WoodfishPalette,
  defaultEffectValues,
  isEffectId,
  normalizeBackground,
  normalizeFontPreset,
  normalizeGlow,
  normalizePerformanceMode,
  normalizeTextGradient,
  patchEffectValues,
  sanitizeCustomCssRules,
} from '@woodfish/theme-core';
import { SquircleView, normalizeSquircleView } from '@woodfish/renderer-runtime';
import { DshPersistedConfig } from './protocol';

export type DshMode = PaletteTone;
export const DSH_DEFAULT_BACKGROUND_ID = 'caiyun';
export const DSH_GRADIENT_BACKGROUND_ID = 'gradient';
export type DshBackgroundId = string;
export type DshEffectOverrides = Record<string, Record<string, number | boolean | string>>;
export type DshSquircleView = SquircleView;

const CUSTOM_BACKGROUND_ID = /^[a-f0-9]{16}$/;
const PALETTE_BY_SLUG = new Map(WOODFISH_PALETTES.map((p) => [p.slug, p]));

export interface DshSettings {
  palette: { dark: string | null; light: string | null };
  fontPreset: FontPresetId;
  performanceMode: PerformanceMode;
  backgroundImage: DshBackgroundId;
  customCss: string[];
  userCss: string;
  effects: DshEffectOverrides;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const section = (input: unknown, key: string): Loose => {
  const v = isObject(input) ? input[key] : undefined;
  return isObject(v) ? v : {};
};

export function dshPalettes(mode: DshMode): WoodfishPalette[] {
  return WOODFISH_PALETTES.filter((p) => p.type === mode);
}

export function findDshPalette(slug: string): WoodfishPalette | undefined {
  return PALETTE_BY_SLUG.get(slug);
}

export function defaultDshPalette(mode: DshMode): string | null {
  return dshPalettes(mode)[0]?.slug ?? null;
}

function paletteFor(mode: DshMode, value: unknown, fallback: string | null): string | null {
  if (value === null || value === '') return null;
  return typeof value === 'string' && PALETTE_BY_SLUG.get(value)?.type === mode ? value : fallback;
}

export function normalizeBackgroundId(value: unknown): DshBackgroundId {
  return value === DSH_DEFAULT_BACKGROUND_ID ||
    value === DSH_GRADIENT_BACKGROUND_ID ||
    (typeof value === 'string' && CUSTOM_BACKGROUND_ID.test(value))
    ? value
    : DSH_DEFAULT_BACKGROUND_ID;
}

function normalizeEffectOverrides(input: unknown): DshEffectOverrides {
  if (!isObject(input)) return {};
  const result: DshEffectOverrides = {};
  for (const [id, rawValues] of Object.entries(input)) {
    if (!isEffectId(id) || !isObject(rawValues)) continue;
    const clean: Record<string, number | boolean | string> = {};
    for (const [key, v] of Object.entries(rawValues)) {
      if (
        typeof v === 'boolean' ||
        typeof v === 'string' ||
        (typeof v === 'number' && Number.isFinite(v))
      ) {
        clean[key] = v;
      }
    }
    if (Object.keys(clean).length) result[id] = clean;
  }
  return result;
}

export function normalizeDshSettings(input: unknown = {}): DshSettings {
  const palette = section(input, 'palette');
  const rawCustom = isObject(input) ? input.customCss : undefined;
  const customList =
    typeof rawCustom === 'string'
      ? rawCustom.trim()
        ? [rawCustom]
        : []
      : Array.isArray(rawCustom)
        ? rawCustom
        : undefined;
  const rawUserCss = isObject(input) ? input.userCss : undefined;
  return {
    palette: {
      dark: paletteFor('dark', palette.dark, defaultDshPalette('dark')),
      light: paletteFor('light', palette.light, defaultDshPalette('light')),
    },
    fontPreset: normalizeFontPreset(isObject(input) ? input.fontPreset : undefined),
    performanceMode: normalizePerformanceMode(isObject(input) ? input.performanceMode : undefined),
    backgroundImage: normalizeBackgroundId(isObject(input) ? input.backgroundImage : undefined),
    customCss: sanitizeCustomCssRules(customList),
    userCss: typeof rawUserCss === 'string' ? rawUserCss.slice(0, 64 * 1024) : '',
    effects: normalizeEffectOverrides(isObject(input) ? input.effects : undefined),
  };
}

export const DEFAULT_DSH_SETTINGS: Readonly<DshSettings> = Object.freeze(normalizeDshSettings());
export const DEFAULT_DSH_PERSISTED_CONFIG: Readonly<DshPersistedConfig> = Object.freeze(
  toPersistedConfig(DEFAULT_DSH_SETTINGS)
);

export function fromPersistedConfig(raw: unknown): DshSettings {
  if (!isObject(raw)) return normalizeDshSettings();
  let parsedEffects: unknown = {};
  if (typeof raw.effectsJson === 'string' && raw.effectsJson.trim() !== '') {
    try {
      parsedEffects = JSON.parse(raw.effectsJson) as unknown;
    } catch {
      parsedEffects = {};
    }
  }
  return normalizeDshSettings({
    palette: {
      dark: raw.paletteDark === '' ? null : raw.paletteDark,
      light: raw.paletteLight === '' ? null : raw.paletteLight,
    },
    fontPreset: raw.fontPreset,
    performanceMode: raw.performanceMode,
    backgroundImage: raw.backgroundImage,
    customCss: typeof raw.customCss === 'string' ? raw.customCss : '',
    userCss: typeof raw.userCss === 'string' ? raw.userCss : '',
    effects: parsedEffects,
  });
}

export function toPersistedConfig(settings: DshSettings): DshPersistedConfig {
  const clean = normalizeDshSettings(settings);
  return {
    paletteDark: clean.palette.dark ?? '',
    paletteLight: clean.palette.light ?? '',
    backgroundImage: clean.backgroundImage,
    fontPreset: clean.fontPreset,
    performanceMode: clean.performanceMode,
    customCss: clean.customCss.join('\n'),
    userCss: clean.userCss,
    effectsJson: JSON.stringify(clean.effects),
  };
}

export function applyDshEffectOverrides<
  T extends { id: string; manifest: EffectManifest; values: EffectValues },
>(sources: readonly T[], overrides: DshEffectOverrides): T[] {
  return sources.map((source) => {
    const base = defaultEffectValues(source.manifest);
    const patch = overrides[source.id];
    return { ...source, values: patch ? patchEffectValues(source.manifest, base, patch) : base };
  });
}

export interface DshCoreView {
  squircleCorners: DshSquircleView;
  palette: DshSettings['palette'];
  fontPreset: FontPresetId;
  performanceMode: PerformanceMode;
  backgroundImage: DshBackgroundId;
  codeGradient: { enabled: boolean } & TextGradientParams;
  codeGlow: { enabled: boolean } & GlowParams;
  background: { enabled: boolean } & BackgroundParams;
  customCss: string[];
}

export function composeDshCoreView(
  settings: DshSettings,
  core: {
    'squircle-corners'?: EffectValues | null;
    'code-gradient'?: EffectValues | null;
    background?: EffectValues | null;
  }
): DshCoreView {
  const code = core['code-gradient'] ?? null;
  const bg = core.background ?? null;
  const perf = settings.performanceMode === 'performance';
  return {
    squircleCorners: normalizeSquircleView(core['squircle-corners']),
    palette: settings.palette,
    fontPreset: settings.fontPreset,
    performanceMode: settings.performanceMode,
    backgroundImage: settings.backgroundImage,
    codeGradient: { enabled: code !== null, ...normalizeTextGradient(code) },
    codeGlow: {
      enabled: !perf && code !== null && code.glow === true,
      ...normalizeGlow({ intensity: code?.glowIntensity }),
    },
    background: { enabled: !perf && bg !== null, ...normalizeBackground(bg) },
    customCss: settings.customCss,
  };
}
