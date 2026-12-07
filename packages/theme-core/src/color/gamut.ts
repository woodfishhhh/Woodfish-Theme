import { findCuspUnit, maxChromaForUnit, normalizeHue } from './oklch';
import { OklchColor } from './types';

const DEG_TO_RAD = Math.PI / 180;

/** Highest OKLCH chroma that still fits in sRGB at this lightness and hue. */
export function maxChromaInGamut(lightness: number, hue: number): number {
  if (!(lightness > 0 && lightness < 1) || !Number.isFinite(hue)) {
    return 0;
  }
  const rad = hue * DEG_TO_RAD;
  return maxChromaForUnit(lightness, Math.cos(rad), Math.sin(rad));
}

const cuspCache = new Map<number, OklchColor>();
const CUSP_CACHE_LIMIT = 512;

/**
 * The most saturated sRGB color of a hue (the gamut "cusp"): the lightness at which the
 * hue reaches its highest chroma. Yellow peaks near white, blue far below it.
 */
export function gamutCusp(hue: number): OklchColor {
  if (!Number.isFinite(hue)) {
    return { l: 0.5, c: 0, h: Number.NaN };
  }
  const key = normalizeHue(hue);
  const cached = cuspCache.get(key);
  if (cached) {
    return { ...cached };
  }
  const rad = key * DEG_TO_RAD;
  const { l, c } = findCuspUnit(Math.cos(rad), Math.sin(rad));
  const best: OklchColor = { l, c, h: key };
  if (cuspCache.size >= CUSP_CACHE_LIMIT) {
    cuspCache.clear();
  }
  cuspCache.set(key, best);
  return { ...best };
}
