import { SquircleView, normalizeSquircleView } from '@woodfish/renderer-runtime';
import {
  BackgroundParams,
  DEFAULT_CURSOR,
  EffectValues,
  FONT_PRESET_IDS,
  FontPresetId,
  GlowParams,
  PERFORMANCE_MODES,
  PerformanceMode,
  TextGradientParams,
  WOODFISH_PALETTES,
  WoodfishPalette,
  normalizeBackground,
  normalizeFontPreset,
  normalizeGlow,
  normalizePerformanceMode,
  normalizeTextGradient,
  sanitizeCustomCssRules,
} from '@woodfish/theme-core';

export type CodexPaletteSlug = string;
export const CODEX_PALETTE_SLUGS: readonly CodexPaletteSlug[] = Object.freeze(
  WOODFISH_PALETTES.map((p) => p.slug)
);
const PALETTE_BY_SLUG = new Map(WOODFISH_PALETTES.map((p) => [p.slug, p]));

export interface CodexSettings {
  palette: { dark: CodexPaletteSlug | null; light: CodexPaletteSlug | null };
  fontPreset: FontPresetId;
  performanceMode: PerformanceMode;
  backgroundImage: CodexBackgroundId;
  pauseVideoWhenUnfocused: boolean;
  workshopEnabled: boolean;
  customCss: string[];
}

export type CodexBackgroundId = string;
export const CODEX_DEFAULT_BACKGROUND_ID = 'caiyun';
export const CODEX_GRADIENT_BACKGROUND_ID = 'gradient';
const SAVED_BACKGROUND_ID = /^[0-9a-f]{12}$/;
const WORKSHOP_BACKGROUND_ID = /^we-[0-9]{1,20}$(?![\s\S])/;

export function isWorkshopBackgroundId(value: string): boolean {
  return WORKSHOP_BACKGROUND_ID.test(value);
}

export function isCodexBackgroundId(value: unknown): value is CodexBackgroundId {
  return (
    typeof value === 'string' &&
    (value === CODEX_DEFAULT_BACKGROUND_ID ||
      value === CODEX_GRADIENT_BACKGROUND_ID ||
      isSavedBackgroundId(value) ||
      isWorkshopBackgroundId(value))
  );
}

export function isSavedBackgroundId(value: string): boolean {
  return SAVED_BACKGROUND_ID.test(value);
}

type Loose = Record<string, unknown>;
const section = (input: unknown, key: string): Loose => {
  const v = input !== null && typeof input === 'object' ? (input as Loose)[key] : undefined;
  return v !== null && typeof v === 'object' ? (v as Loose) : {};
};

export function findCodexPalette(slug: CodexPaletteSlug): WoodfishPalette {
  const palette = PALETTE_BY_SLUG.get(slug);
  if (!palette) throw new Error(`Unknown palette: ${slug}`);
  return palette;
}

export function codexPaletteMode(slug: CodexPaletteSlug): 'dark' | 'light' {
  return findCodexPalette(slug).type === 'light' ? 'light' : 'dark';
}

function paletteFor(mode: 'dark' | 'light', value: unknown): CodexPaletteSlug | null {
  return typeof value === 'string' && PALETTE_BY_SLUG.get(value)?.type === mode ? value : null;
}

export function normalizeCodexSettings(input: unknown = {}): CodexSettings {
  const palette = section(input, 'palette');
  const loose = input !== null && typeof input === 'object' ? (input as Loose) : {};
  const image = loose.backgroundImage ?? section(input, 'background').image;
  return {
    palette: { dark: paletteFor('dark', palette.dark), light: paletteFor('light', palette.light) },
    fontPreset: normalizeFontPreset(loose.fontPreset),
    performanceMode: normalizePerformanceMode(loose.performanceMode),
    backgroundImage: isCodexBackgroundId(image) ? image : CODEX_DEFAULT_BACKGROUND_ID,
    pauseVideoWhenUnfocused: loose.pauseVideoWhenUnfocused !== false,
    workshopEnabled: loose.workshopEnabled === true,
    customCss: sanitizeCustomCssRules(loose.customCss),
  };
}

export const DEFAULT_CODEX_SETTINGS: Readonly<CodexSettings> =
  Object.freeze(normalizeCodexSettings());
export const DEFAULT_CODEX_CARET_STOPS: readonly string[] = DEFAULT_CURSOR.gradientStops;

const LEGACY_MAP: ReadonlyArray<
  readonly [string, string, readonly string[], Readonly<Record<string, string>>?]
> = [
  [
    'code-gradient',
    'codeGradient',
    ['enabled', 'angle', 'hueShift', 'lightnessDelta', 'neutralChroma'],
  ],
  [
    'code-gradient',
    'codeGlow',
    ['enabled', 'intensity'],
    { enabled: 'glow', intensity: 'glowIntensity' },
  ],
  [
    'glass',
    'glass',
    [
      'enabled',
      'mode',
      'blur',
      'saturate',
      'opacity',
      'noise',
      'borderRadius',
      'animations',
      'reveal',
    ],
  ],
  ['accent', 'accent', ['enabled']],
  ['thread-ring', 'accent', ['enabled']],
  ['caret', 'caret', ['enabled']],
  ['rainbow-text', 'bodyText', ['enabled']],
  [
    'background',
    'background',
    ['enabled', 'opacity', 'blur', 'mask', 'saturate', 'luminosity', 'size', 'position'],
  ],
];

export function legacyEffectValues(input: unknown): Record<string, Loose> {
  const result: Record<string, Loose> = {};
  const add = (id: string, source: Loose, keys: readonly string[], rename: Loose = {}): void => {
    const picked: Loose = {};
    for (const k of keys) {
      if (k in source) picked[typeof rename[k] === 'string' ? rename[k] : k] = source[k];
    }
    if (Object.keys(picked).length) result[id] = { ...result[id], ...picked };
  };
  for (const [id, sec, keys, rename] of LEGACY_MAP) add(id, section(input, sec), keys, rename);
  const sq =
    input !== null && typeof input === 'object' ? (input as Loose).squircleCorners : undefined;
  if (typeof sq === 'boolean') result['squircle-corners'] = { enabled: sq };
  else
    add('squircle-corners', section(input, 'squircleCorners'), [
      'enabled',
      'scale',
      'shape',
      'scanHardcoded',
    ]);
  return result;
}

export type CodexSquircleView = SquircleView;

export interface CodexCoreView {
  squircleCorners: CodexSquircleView;
  palette: CodexSettings['palette'];
  fontPreset: FontPresetId;
  performanceMode: PerformanceMode;
  codeGradient: { enabled: boolean } & TextGradientParams;
  codeGlow: { enabled: boolean } & GlowParams;
  background: {
    enabled: boolean;
    image: CodexBackgroundId;
    pauseVideoWhenUnfocused: boolean;
  } & BackgroundParams;
  customCss: string[];
}

export function composeCodexCoreView(
  settings: CodexSettings,
  core: {
    'squircle-corners'?: EffectValues | boolean | null;
    'code-gradient'?: EffectValues | null;
    background?: EffectValues | null;
  }
): CodexCoreView {
  const code = core['code-gradient'] ?? null;
  const bg = core.background ?? null;
  const perf = settings.performanceMode === 'performance';
  return {
    squircleCorners: normalizeSquircleView(core['squircle-corners']),
    palette: settings.palette,
    fontPreset: settings.fontPreset,
    performanceMode: settings.performanceMode,
    codeGradient: { enabled: code !== null, ...normalizeTextGradient(code) },
    codeGlow: {
      enabled: !perf && code !== null && code.glow === true,
      ...normalizeGlow({ intensity: code?.glowIntensity }),
    },
    background: {
      enabled: !perf && bg !== null,
      image:
        !settings.workshopEnabled && isWorkshopBackgroundId(settings.backgroundImage)
          ? CODEX_DEFAULT_BACKGROUND_ID
          : settings.backgroundImage,
      pauseVideoWhenUnfocused: settings.pauseVideoWhenUnfocused,
      ...normalizeBackground(bg),
    },
    customCss: settings.customCss,
  };
}

export interface CodexSettingsPatch {
  palette?: { dark?: CodexPaletteSlug | null; light?: CodexPaletteSlug | null };
  fontPreset?: FontPresetId;
  performanceMode?: PerformanceMode;
  backgroundImage?: CodexBackgroundId;
  pauseVideoWhenUnfocused?: boolean;
  workshopEnabled?: boolean;
  effects?: Record<string, Record<string, unknown>>;
  reset?: string[];
}

export function applyCodexSettingsPatch(settings: CodexSettings, patch: unknown): CodexSettings {
  const next = normalizeCodexSettings(settings);
  if (patch === null || typeof patch !== 'object') return next;
  const palette = section(patch, 'palette');
  for (const mode of ['dark', 'light'] as const) {
    if (palette[mode] === null) next.palette[mode] = null;
    else if (palette[mode] !== undefined)
      next.palette[mode] = paletteFor(mode, palette[mode]) ?? next.palette[mode];
  }
  const fontPreset = (patch as Loose).fontPreset;
  if (
    typeof fontPreset === 'string' &&
    (FONT_PRESET_IDS as readonly string[]).includes(fontPreset)
  ) {
    next.fontPreset = fontPreset as FontPresetId;
  }
  const performanceMode = (patch as Loose).performanceMode;
  if (
    typeof performanceMode === 'string' &&
    (PERFORMANCE_MODES as readonly string[]).includes(performanceMode)
  ) {
    next.performanceMode = performanceMode as PerformanceMode;
  }
  const image = (patch as Loose).backgroundImage;
  if (isCodexBackgroundId(image)) next.backgroundImage = image;
  const pause = (patch as Loose).pauseVideoWhenUnfocused;
  if (typeof pause === 'boolean') next.pauseVideoWhenUnfocused = pause;
  const workshopEnabled = (patch as Loose).workshopEnabled;
  if (typeof workshopEnabled === 'boolean') next.workshopEnabled = workshopEnabled;
  return next;
}
