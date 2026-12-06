import { NumericRange, sanitizeEnum, sanitizeGradientStops, sanitizeNumber } from './sanitize';

export interface TextGradientParams {
  hueShift: number;
  lightnessDelta: number;
  neutralChroma: number;
  angle: number;
}

export interface GlowParams {
  intensity: number;
}

export interface CursorParams {
  animationDuration: number;
  gradientStops: string[];
  borderRadius: number;
  glowBlur: number;
  glowOpacity: number;
}

export const GLASS_MODES = ['blur', 'acrylic'] as const;
export type GlassMode = (typeof GLASS_MODES)[number];

export interface GlassParams {
  mode: GlassMode;
  blur: number;
  saturate: number;
  opacity: number;
  noise: number;
  borderRadius: number;
}

export const NATIVE_WINDOWS_MATERIALS = ['acrylic', 'mica', 'tabbed'] as const;
export type NativeWindowsMaterial = (typeof NATIVE_WINDOWS_MATERIALS)[number];

export const NATIVE_MAC_VIBRANCY = [
  'under-window',
  'sidebar',
  'fullscreen-ui',
  'hud',
  'window',
  'content',
] as const;
export type NativeMacVibrancy = (typeof NATIVE_MAC_VIBRANCY)[number];

export interface NativeWindowParams {
  windowsMaterial: NativeWindowsMaterial;
  macVibrancy: NativeMacVibrancy;
  opacity: number;
}

export const BACKGROUND_SIZES = ['cover', 'contain'] as const;
export type BackgroundSize = (typeof BACKGROUND_SIZES)[number];

export const BACKGROUND_POSITIONS = ['center', 'top', 'bottom', 'left', 'right'] as const;
export type BackgroundPosition = (typeof BACKGROUND_POSITIONS)[number];

export interface BackgroundParams {
  opacity: number;
  blur: number;
  mask: number;
  saturate: number;
  luminosity: number;
  secondaryBlur: number;
  size: BackgroundSize;
  position: BackgroundPosition;
  transition: number;
  fill: string[];
}

type Ranges<T> = { readonly [K in keyof T as T[K] extends number ? K : never]: NumericRange };

function freezeRanges<T extends Record<string, NumericRange>>(ranges: T): Readonly<T> {
  for (const range of Object.values(ranges)) Object.freeze(range);
  return Object.freeze(ranges);
}

const range = (minimum: number, maximum: number): NumericRange => ({ minimum, maximum });

export const DEFAULT_TEXT_GRADIENT: Readonly<TextGradientParams> = /* @__PURE__ */ Object.freeze({
  hueShift: 32,
  lightnessDelta: 0.12,
  neutralChroma: 0.075,
  angle: 45,
});

export const TEXT_GRADIENT_RANGES: Ranges<TextGradientParams> = /* @__PURE__ */ freezeRanges({
  hueShift: range(0, 180),
  lightnessDelta: range(0, 0.5),
  neutralChroma: range(0, 0.4),
  angle: range(0, 360),
});

export const DEFAULT_GLOW: Readonly<GlowParams> = /* @__PURE__ */ Object.freeze({ intensity: 1 });
export const GLOW_RANGES: Ranges<GlowParams> = /* @__PURE__ */ freezeRanges({
  intensity: range(0.1, 3),
});

export const DEFAULT_CURSOR_GRADIENT_STOPS: readonly string[] = /* @__PURE__ */ Object.freeze([
  '#ff2d95',
  '#ff4500',
  '#ffd700',
  '#7cfc00',
  '#00ffff',
  '#1e90ff',
  '#9370db',
  '#ff00ff',
  '#ff1493',
]);

export const DEFAULT_CURSOR: Readonly<Omit<CursorParams, 'gradientStops'>> & {
  readonly gradientStops: readonly string[];
} = /* @__PURE__ */ Object.freeze({
  animationDuration: 8,
  gradientStops: DEFAULT_CURSOR_GRADIENT_STOPS,
  borderRadius: 2,
  glowBlur: 0,
  glowOpacity: 0.7,
});

export const CURSOR_RANGES: Ranges<CursorParams> = /* @__PURE__ */ freezeRanges({
  animationDuration: range(1, 60),
  borderRadius: range(0, 24),
  glowBlur: range(0, 24),
  glowOpacity: range(0, 1),
});

export const DEFAULT_GLASS: Readonly<GlassParams> = /* @__PURE__ */ Object.freeze({
  mode: 'blur',
  blur: 30,
  saturate: 125,
  opacity: 0.7,
  noise: 0.02,
  borderRadius: 0,
});

export const GLASS_RANGES: Ranges<GlassParams> = /* @__PURE__ */ freezeRanges({
  blur: range(0, 60),
  saturate: range(100, 250),
  opacity: range(0.15, 1),
  noise: range(0, 0.2),
  borderRadius: range(0, 16),
});

export const DEFAULT_NATIVE_WINDOW: Readonly<NativeWindowParams> = /* @__PURE__ */ Object.freeze({
  windowsMaterial: 'acrylic',
  macVibrancy: 'under-window',
  opacity: 0.78,
});

export const NATIVE_WINDOW_RANGES: Ranges<NativeWindowParams> = /* @__PURE__ */ freezeRanges({
  opacity: range(0.3, 1),
});

export const DEFAULT_BACKGROUND_FILL: readonly string[] = /* @__PURE__ */ Object.freeze([
  '#2990bd',
  '#e2ab5b',
  '#e384be',
]);

export const DEFAULT_BACKGROUND: Readonly<Omit<BackgroundParams, 'fill'>> & {
  readonly fill: readonly string[];
} = /* @__PURE__ */ Object.freeze({
  opacity: 0.15,
  blur: 10,
  mask: 0.35,
  saturate: 150,
  luminosity: 0.1,
  secondaryBlur: 10,
  size: 'cover',
  position: 'center',
  transition: 30,
  fill: DEFAULT_BACKGROUND_FILL,
});

export const BACKGROUND_RANGES: Ranges<BackgroundParams> = /* @__PURE__ */ freezeRanges({
  opacity: range(0, 1),
  blur: range(0, 60),
  mask: range(0, 1),
  saturate: range(100, 250),
  luminosity: range(0, 0.6),
  secondaryBlur: range(0, 40),
  transition: range(0, 1000),
});

type Loose<T> = { readonly [K in keyof T]?: unknown } & Readonly<Record<string, unknown>>;

function pickNumbers<R extends Record<string, NumericRange>>(
  input: Record<string, unknown>,
  defaults: Record<keyof R, number>,
  ranges: R
): Record<keyof R, number> {
  const out = {} as Record<keyof R, number>;
  for (const key of Object.keys(ranges) as Array<keyof R>) {
    out[key] = sanitizeNumber(input[key as string], defaults[key], ranges[key]);
  }
  return out;
}

export function normalizeTextGradient(
  input?: Loose<TextGradientParams> | null
): TextGradientParams {
  return pickNumbers(input ?? {}, DEFAULT_TEXT_GRADIENT, TEXT_GRADIENT_RANGES);
}

export function normalizeGlow(input?: Loose<GlowParams> | null): GlowParams {
  return pickNumbers(input ?? {}, DEFAULT_GLOW, GLOW_RANGES);
}

export function normalizeCursor(input?: Loose<CursorParams> | null): CursorParams {
  const partial = input ?? {};
  return {
    ...pickNumbers(partial, DEFAULT_CURSOR, CURSOR_RANGES),
    gradientStops: sanitizeGradientStops(partial.gradientStops, DEFAULT_CURSOR.gradientStops),
  };
}

export function normalizeGlass(input?: Loose<GlassParams> | null): GlassParams {
  const partial = input ?? {};
  return {
    ...pickNumbers(partial, DEFAULT_GLASS, GLASS_RANGES),
    mode: sanitizeEnum(partial.mode, GLASS_MODES, DEFAULT_GLASS.mode),
  };
}

export function normalizeNativeWindow(
  input?: Loose<NativeWindowParams> | null
): NativeWindowParams {
  const partial = input ?? {};
  return {
    ...pickNumbers(partial, DEFAULT_NATIVE_WINDOW, NATIVE_WINDOW_RANGES),
    windowsMaterial: sanitizeEnum(
      partial.windowsMaterial,
      NATIVE_WINDOWS_MATERIALS,
      DEFAULT_NATIVE_WINDOW.windowsMaterial
    ),
    macVibrancy: sanitizeEnum(
      partial.macVibrancy,
      NATIVE_MAC_VIBRANCY,
      DEFAULT_NATIVE_WINDOW.macVibrancy
    ),
  };
}

export function normalizeBackground(input?: Loose<BackgroundParams> | null): BackgroundParams {
  const partial = input ?? {};
  return {
    ...pickNumbers(partial, DEFAULT_BACKGROUND, BACKGROUND_RANGES),
    size: sanitizeEnum(partial.size, BACKGROUND_SIZES, DEFAULT_BACKGROUND.size),
    position: sanitizeEnum(partial.position, BACKGROUND_POSITIONS, DEFAULT_BACKGROUND.position),
    fill: sanitizeGradientStops(partial.fill, DEFAULT_BACKGROUND.fill),
  };
}
