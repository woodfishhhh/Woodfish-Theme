export * from './color/types';
export { clamp, parseCssColor, requireCssColor } from './color/parse';
export {
  gamutMapOklch,
  hueDistance,
  isInSrgbGamut,
  linearToSrgb,
  normalizeHue,
  oklchToRgb,
  rgbToOklch,
  srgbToLinear,
} from './color/oklch';
export { formatRgba, withHexAlpha } from './color/format';
export { contrastRatio, relativeLuminance } from './color/contrast';
export { isValidCssColor } from './color/validate';
export { gamutCusp, maxChromaInGamut } from './color/gamut';

export {
  DEFAULT_ANCHOR_HUE,
  NEUTRAL_CHROMA_THRESHOLD,
  deriveTokenGradient,
  offsetLightness,
} from './gradient/tokenGradient';
export type { TokenGradientColors, TokenGradientOptions } from './gradient/tokenGradient';
export { isPunctuationOnly, pickAccentHue, rankPaletteAnchorHue } from './gradient/anchorHue';
export { findPresetGradient, matchGradientPreset } from './gradient/presets';
export type { GradientPreset, PresetGradient } from './gradient/presets';

export * from './effects/params';
export {
  DEFAULT_FONT_PRESET,
  FONT_PRESETS,
  FONT_PRESET_IDS,
  GEMINI_TYPOGRAPHY,
  isGeminiPaletteSlug,
  normalizeFontPreset,
  resolveTypography,
} from './effects/typography';
export type { FontPresetId, FontPresetSpec, TypographyStack } from './effects/typography';
export {
  DEFAULT_PERFORMANCE_MODE,
  PERFORMANCE_MODES,
  PERFORMANCE_MODE_SPECS,
  normalizePerformanceMode,
} from './effects/performance';
export type { PerformanceMode, PerformanceModeSpec } from './effects/performance';
export { GLOW_RADII } from './effects/glow';
export { BUILT_IN_PRESETS, PRESET_KEYS } from './effects/looks';
export type { BuiltInPreset, PresetValues } from './effects/looks';
export {
  EFFECT_INPUT_LIMITS,
  containsUnsafeCss,
  sanitizeBoolean,
  sanitizeCustomCssRules,
  sanitizeEnum,
  sanitizeGradientStops,
  sanitizeNumber,
} from './effects/sanitize';
export type { NumericRange } from './effects/sanitize';
export {
  BACKGROUND_IMAGE_LIMITS,
  BACKGROUND_IMAGE_TYPES,
  backgroundImageExtension,
  needsBackgroundCompression,
  readBackgroundImageInfo,
} from './effects/backgroundImage';
export type { BackgroundImageInfo, BackgroundImageType } from './effects/backgroundImage';
export {
  EFFECT_HOSTS,
  EffectManifestError,
  defaultEffectValues,
  effectCssVariable,
  effectCssVariables,
  effectValuesFromCss,
  isEffectId,
  normalizeEffectManifest,
  normalizeEffectValues,
  patchEffectValues,
} from './effects/plugins';
export type {
  EffectHost,
  EffectManifest,
  EffectParamOption,
  EffectParamSpec,
  EffectParamType,
  EffectValues,
} from './effects/plugins';

export * from './palettes/types';
export { ORIGINAL_PALETTES } from './palettes/originals';
export { PORTED_PALETTES } from './palettes/ported';
export { WOODFISH_PALETTES } from './palettes/all';
export {
  GRADIENT_PRESETS,
  detectGradientPreset,
  findGradientPreset,
} from './palettes/gradientPresets';
export {
  MIN_COMMENT_CONTRAST,
  MIN_KEYWORD_VARIABLE_HUE_DISTANCE,
  MIN_TOKEN_CONTRAST,
  MIN_UI_SUBTLE_CONTRAST,
  MIN_UI_TEXT_CONTRAST,
  paletteContrast,
  paletteHueDistance,
  paletteOklch,
  validatePalette,
} from './palettes/validate';
