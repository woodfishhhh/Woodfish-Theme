import { contrastRatio, relativeLuminance } from '../color/contrast';
import { formatRgba } from '../color/format';
import { gamutCusp, maxChromaInGamut } from '../color/gamut';
import { findCuspUnit, gamutMapOklch, maxChromaForUnit, rgbToOklch } from '../color/oklch';
import { clamp, parseCssColor } from '../color/parse';
import { OklchColor, RgbColor, RgbaColor } from '../color/types';
import { GradientPreset, findPresetGradient } from './presets';

/** Below this OKLCH chroma a color is treated as neutral (white, grey) and borrows an anchor hue. */
export const NEUTRAL_CHROMA_THRESHOLD = 0.045;
/** Hue used when neither the token palette nor the host accent colors provide one. */
export const DEFAULT_ANCHOR_HUE = 300;

const DEG_TO_RAD = Math.PI / 180;
const END_VIVIDNESS = 0.85;
const DIM_VIVIDNESS = 0.3;
const DIM_CONTRAST = 3;
const END_LIGHTNESS_PULL = 0.5;
const RAINBOW_LIGHTNESS_PULL = 0.7;
const RAINBOW_STOP_COUNT = 9;
const PASTEL_EDGE_STEP = 0.005;
const JEWEL_CHROMA_FACTOR = 2;
const LIGHT_GLOW_LIGHTNESS = 0.8;
const LIGHT_GLOW_MIN_CHROMA = 0.12;
const LIGHT_GLOW_NEUTRAL_LIGHTNESS = 0.96;
const LIGHT_GLOW_NEUTRAL_CHROMA = 0.02;
const READABLE_CONTRAST = 4.5;
const READABILITY_STEP = 0.01;
const READABILITY_MAX_STEPS = 100;

export interface TokenGradientOptions {
  anchorHue: number;
  hueShift: number;
  lightnessDelta: number;
  neutralChroma: number;
  punctuation: boolean;
  background?: string | null;
  foreground?: string | null;
  preset?: GradientPreset | null;
}

export interface TokenGradientColors {
  stops: string[];
  angle: number | null;
  base: string;
  glowNear: string;
  glowMid: string;
  glowFar: string;
  punctuationNear: string;
  punctuationFar: string;
  neutral: boolean;
  preset: boolean;
}

/** Moves lightness by `delta`, mirroring the step when it would leave [0, 1]. */
export function offsetLightness(lightness: number, delta: number): number {
  const shifted = lightness + delta;
  return shifted >= 0 && shifted <= 1 ? shifted : clamp(lightness - delta);
}

interface BgInfo {
  rgb: RgbColor;
  light: boolean;
  direction: 1 | -1;
}

interface Readability {
  background: RgbColor;
  minimum: number;
  direction: 1 | -1;
}

function parseBackground(background: string | null | undefined): BgInfo | null {
  const parsed = background ? parseCssColor(background) : null;
  if (!parsed || parsed.alpha === 0) return null;
  const light = rgbToOklch(parsed).l >= 0.5;
  return { rgb: parsed, light, direction: light ? -1 : 1 };
}

function roundRgb(color: RgbColor): RgbColor {
  return {
    r: Math.round(clamp(color.r, 0, 255)),
    g: Math.round(clamp(color.g, 0, 255)),
    b: Math.round(clamp(color.b, 0, 255)),
  };
}

function stepReadable(
  color: OklchColor,
  background: RgbColor,
  minimum: number,
  direction: 1 | -1
): { rgb: RgbColor; ratio: number } {
  let l = color.l;
  let bestRgb = gamutMapOklch(color);
  let bestRatio = contrastRatio(roundRgb(bestRgb), background);
  for (let step = 0; step < READABILITY_MAX_STEPS; step += 1) {
    const nextL = clamp(l + direction * READABILITY_STEP);
    if (nextL === l) break;
    l = nextL;
    const rgb = gamutMapOklch({ l, c: color.c, h: color.h });
    const ratio = contrastRatio(roundRgb(rgb), background);
    if (ratio > bestRatio) {
      bestRgb = rgb;
      bestRatio = ratio;
    }
    if (ratio >= minimum) return { rgb, ratio };
  }
  return { rgb: bestRgb, ratio: bestRatio };
}

function toReadableRgb(color: OklchColor, readability: Readability | null): RgbColor {
  const initial = gamutMapOklch(color);
  if (!readability) return initial;
  const { background, minimum, direction } = readability;
  if (contrastRatio(roundRgb(initial), background) >= minimum) return initial;
  const primary = stepReadable(color, background, minimum, direction);
  if (primary.ratio >= minimum) return primary.rgb;
  const fallback = stepReadable(color, background, minimum, direction === 1 ? -1 : 1);
  return fallback.ratio > primary.ratio ? fallback.rgb : primary.rgb;
}

function deriveChromaticStops(
  base: OklchColor,
  options: TokenGradientOptions,
  dim: boolean
): OklchColor[] {
  const turn = dim || options.punctuation ? options.hueShift / 2 : options.hueShift;
  const hue = base.h + turn;
  const delta = (gamutCusp(hue).l - base.l) * END_LIGHTNESS_PULL;
  const lightness = dim
    ? base.l
    : clamp(base.l + clamp(delta, -options.lightnessDelta, options.lightnessDelta));
  const headroom = maxChromaInGamut(lightness, hue);
  const chroma = Math.max(
    base.c,
    base.c + (headroom - base.c) * (dim ? DIM_VIVIDNESS : END_VIVIDNESS)
  );
  return [base, { l: lightness, c: chroma, h: hue }];
}

/**
 * Binary search on the 0.005 grid from the cusp to the white/black pole for the furthest
 * lightness carrying `chroma`. Matches linear stepping with O(log N) work.
 */
function pastelEdge(hue: number, chroma: number, direction: 1 | -1): number {
  const rad = hue * DEG_TO_RAD;
  const cosH = Math.cos(rad);
  const sinH = Math.sin(rad);
  const cusp = findCuspUnit(cosH, sinH);
  if (chroma >= cusp.c) return clamp(Math.round(cusp.l / PASTEL_EDGE_STEP) * PASTEL_EDGE_STEP);
  if (direction > 0) {
    let lo = Math.max(1, Math.floor(cusp.l / PASTEL_EDGE_STEP));
    let hi = 199;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (maxChromaForUnit(mid * PASTEL_EDGE_STEP, cosH, sinH) >= chroma) lo = mid;
      else hi = mid - 1;
    }
    return clamp(lo * PASTEL_EDGE_STEP);
  }
  let lo = 1;
  let hi = Math.min(199, Math.ceil(cusp.l / PASTEL_EDGE_STEP));
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (maxChromaForUnit(mid * PASTEL_EDGE_STEP, cosH, sinH) >= chroma) hi = mid;
    else lo = mid + 1;
  }
  return clamp(lo * PASTEL_EDGE_STEP);
}

function deriveRainbowStops(
  base: OklchColor,
  options: TokenGradientOptions,
  direction: 1 | -1
): OklchColor[] {
  const stops = new Array<OklchColor>(RAINBOW_STOP_COUNT);
  for (let i = 0; i < RAINBOW_STOP_COUNT; i += 1) {
    const hue = options.anchorHue + (360 * i) / (RAINBOW_STOP_COUNT - 1);
    if (direction < 0) {
      const l = clamp(base.l + options.lightnessDelta);
      stops[i] = {
        l,
        c: Math.min(options.neutralChroma * JEWEL_CHROMA_FACTOR, maxChromaInGamut(l, hue)),
        h: hue,
      };
    } else {
      const edge = pastelEdge(hue, options.neutralChroma, direction);
      const room = (edge - base.l) * direction;
      const offset = room > 0 ? room * RAINBOW_LIGHTNESS_PULL * direction : edge - base.l;
      const l = clamp(base.l + clamp(offset, -options.lightnessDelta, options.lightnessDelta));
      stops[i] = { l, c: Math.min(options.neutralChroma, maxChromaInGamut(l, hue)), h: hue };
    }
  }
  return stops;
}

function sameOpaqueColor(left: RgbaColor, right: string): boolean {
  const other = parseCssColor(right);
  return (
    other !== null &&
    Math.round(left.r) === Math.round(other.r) &&
    Math.round(left.g) === Math.round(other.g) &&
    Math.round(left.b) === Math.round(other.b) &&
    left.alpha === other.alpha
  );
}

function deriveStops(
  parsed: RgbaColor,
  base: OklchColor,
  neutral: boolean,
  options: TokenGradientOptions,
  bg: BgInfo | null
): string[] {
  const sourceContrast = bg ? contrastRatio(parsed, bg.rgb) : 0;
  const readability: Readability | null = bg
    ? {
        background: bg.rgb,
        minimum: Math.min(READABLE_CONTRAST, sourceContrast),
        direction: relativeLuminance(parsed) >= relativeLuminance(bg.rgb) ? 1 : -1,
      }
    : null;
  let stops: OklchColor[];
  if (!neutral) {
    stops = deriveChromaticStops(base, options, bg !== null && sourceContrast < DIM_CONTRAST);
  } else {
    const isBody = options.foreground
      ? sameOpaqueColor(parsed, options.foreground)
      : bg
        ? sourceContrast >= READABLE_CONTRAST
        : base.l >= 0.7 || base.l <= 0.4;
    if (!options.punctuation && isBody) {
      stops = deriveRainbowStops(base, options, bg ? bg.direction : base.l >= 0.5 ? 1 : -1);
    } else {
      stops = [
        base,
        {
          l: base.l,
          c: Math.max(base.c, options.neutralChroma / 2),
          h: options.anchorHue + (options.punctuation ? 0 : options.hueShift / 2),
        },
      ];
    }
  }
  return stops.map((stop) =>
    formatRgba(stop === base ? parsed : toReadableRgb(stop, readability), parsed.alpha)
  );
}

function glowSource(
  parsed: RgbaColor,
  base: OklchColor,
  neutral: boolean,
  options: TokenGradientOptions,
  bg: BgInfo | null
): RgbColor {
  if (!bg || !bg.light) return parsed;
  const hue = neutral ? options.anchorHue : base.h;
  const l = neutral ? LIGHT_GLOW_NEUTRAL_LIGHTNESS : LIGHT_GLOW_LIGHTNESS;
  const c = neutral ? LIGHT_GLOW_NEUTRAL_CHROMA : Math.max(base.c, LIGHT_GLOW_MIN_CHROMA);
  return gamutMapOklch({ l, c: Math.min(c, maxChromaInGamut(l, hue)), h: hue });
}

const gradientCache = new Map<string, TokenGradientColors | null>();
const GRADIENT_CACHE_LIMIT = 512;

function setGradientCache(key: string, value: TokenGradientColors | null): void {
  if (gradientCache.size >= GRADIENT_CACHE_LIMIT) {
    gradientCache.clear();
  }
  gradientCache.set(key, value);
}

export function deriveTokenGradient(
  cssColor: string,
  options: TokenGradientOptions
): TokenGradientColors | null {
  const canCache = !options.preset;
  let cacheKey = '';
  if (canCache) {
    cacheKey = JSON.stringify([
      cssColor,
      options.anchorHue,
      options.hueShift,
      options.lightnessDelta,
      options.neutralChroma,
      options.punctuation ? 1 : 0,
      options.background ?? '',
      options.foreground ?? '',
    ]);
    const cached = gradientCache.get(cacheKey);
    if (cached !== undefined) {
      return cached ? { ...cached, stops: [...cached.stops] } : null;
    }
  }

  const parsed = parseCssColor(cssColor);
  if (!parsed) {
    if (canCache) setGradientCache(cacheKey, null);
    return null;
  }

  const base = rgbToOklch(parsed);
  const neutral = base.c < NEUTRAL_CHROMA_THRESHOLD;
  const tuned = options.preset ? findPresetGradient(options.preset, parsed) : null;
  const bg = parseBackground(options.background);
  const { near, mid, far } = glowOpacities(neutral, options.punctuation);
  const glow = glowSource(parsed, base, neutral, options, bg);

  const result: TokenGradientColors = {
    stops: tuned ? [...tuned.stops] : deriveStops(parsed, base, neutral, options, bg),
    angle: tuned ? tuned.angle : null,
    base: formatRgba(parsed, parsed.alpha),
    glowNear: formatRgba(glow, parsed.alpha * near),
    glowMid: formatRgba(glow, parsed.alpha * mid),
    glowFar: formatRgba(glow, parsed.alpha * far),
    punctuationNear: formatRgba(glow, parsed.alpha * 0.28),
    punctuationFar: formatRgba(glow, parsed.alpha * 0.12),
    neutral,
    preset: tuned !== null,
  };

  if (canCache) {
    setGradientCache(cacheKey, result);
    return { ...result, stops: [...result.stops] };
  }
  return result;
}

/** Alpha of each token-shadow layer, before applying the source color's alpha. */
export function glowOpacities(
  neutral: boolean,
  punctuation: boolean
): { near: number; mid: number; far: number } {
  return {
    near: punctuation ? 0.28 : neutral ? 0.58 : 0.72,
    mid: punctuation ? 0.12 : neutral ? 0.28 : 0.42,
    far: neutral ? 0.12 : 0.2,
  };
}
