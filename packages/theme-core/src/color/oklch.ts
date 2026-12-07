import { OklchColor, RgbColor } from './types';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const INV_GAMMA = 1 / 2.4;

const SRGB_LUT = new Float64Array(256);
for (let i = 0; i < 256; i += 1) {
  const c = i / 255;
  SRGB_LUT[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function srgbToLinear(value: number): number {
  const idx = value | 0;
  if (idx === value && idx >= 0 && idx <= 255) return SRGB_LUT[idx];
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(value: number): number {
  const channel = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** INV_GAMMA - 0.055;
  return channel * 255;
}

/** Converts sRGB to OKLCH. The hue is the raw `atan2` angle in (-180, 180]. */
export function rgbToOklch(color: RgbColor): OklchColor {
  const red = srgbToLinear(color.r);
  const green = srgbToLinear(color.g);
  const blue = srgbToLinear(color.b);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, b),
    h: Math.atan2(b, a) * RAD_TO_DEG,
  };
}

/** Converts OKLCH to sRGB without clamping; check {@link isInSrgbGamut} or use {@link gamutMapOklch}. */
export function oklchToRgb(color: OklchColor): RgbColor {
  const rad = color.h * DEG_TO_RAD;
  const a = color.c * Math.cos(rad);
  const b = color.c * Math.sin(rad);
  const l_ = color.l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = color.l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = color.l - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return {
    r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

export function isInSrgbGamut(color: RgbColor): boolean {
  const { r, g, b } = color;
  return r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255;
}

/** Analytic max saturation S = C/L in sRGB for unit direction (a, b) (Ottosson). */
export function computeMaxSaturation(a: number, b: number): number {
  let k0: number, k1: number, k2: number, k3: number, k4: number;
  let wl: number, wm: number, ws: number;
  if (-1.88170328 * a - 0.80936493 * b > 1) {
    k0 = 1.19086277;
    k1 = 1.76576728;
    k2 = 0.59662641;
    k3 = 0.75515197;
    k4 = 0.56771245;
    wl = 4.0767416621;
    wm = -3.3077115913;
    ws = 0.2309699292;
  } else if (1.81444104 * a - 1.19445276 * b > 1) {
    k0 = 0.73956515;
    k1 = -0.45954404;
    k2 = 0.08285427;
    k3 = 0.1254107;
    k4 = 0.14503204;
    wl = -1.2684380046;
    wm = 2.6097574011;
    ws = -0.3413193965;
  } else {
    k0 = 1.35733652;
    k1 = -0.00915799;
    k2 = -1.1513021;
    k3 = -0.50559606;
    k4 = 0.00692167;
    wl = -0.0041960863;
    wm = -0.7034186147;
    ws = 1.707614701;
  }
  let S = k0 + k1 * a + k2 * b + k3 * a * a + k4 * a * b;
  const kL = 0.3963377774 * a + 0.2158037573 * b;
  const kM = -0.1055613458 * a - 0.0638541728 * b;
  const kS = -0.0894841775 * a - 1.291485548 * b;
  // 3 Halley steps converge to < 1e-11 across the entire hue circle (including blue corner h≈264°).
  for (let step = 0; step < 3; step += 1) {
    const l_ = 1 + S * kL;
    const m_ = 1 + S * kM;
    const s_ = 1 + S * kS;
    const f = wl * l_ * l_ * l_ + wm * m_ * m_ * m_ + ws * s_ * s_ * s_;
    const f1 = 3 * (wl * kL * l_ * l_ + wm * kM * m_ * m_ + ws * kS * s_ * s_);
    const f2 = 6 * (wl * kL * kL * l_ + wm * kM * kM * m_ + ws * kS * kS * s_);
    S -= (f * f1) / (f1 * f1 - 0.5 * f * f2);
  }
  return S;
}

const PULLBACK_EPS = [1e-11, 1e-9, 1e-7, 1e-5, 1e-3, 1e-1] as const;

/**
 * Pulls chroma back by the smallest representable step when IEEE-754 rounding places a linear
 * channel outside [0, 1]. Uses oklchToRgb's exact arithmetic order so isInSrgbGamut(oklchToRgb(...))
 * holds even as L approaches 1 where relative shifts fall below 1 ULP.
 */
function pullBackToGamut(L: number, C: number, a: number, b: number): number {
  if (!(C > 0)) return 0;
  let c = C;
  for (let i = 0; i <= PULLBACK_EPS.length; i += 1) {
    const ca = c * a;
    const cb = c * b;
    const l_ = L + 0.3963377774 * ca + 0.2158037573 * cb;
    const m_ = L - 0.1055613458 * ca - 0.0638541728 * cb;
    const s_ = L - 0.0894841775 * ca - 1.291485548 * cb;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    if (r >= 0 && r <= 1 && g >= 0 && g <= 1 && bl >= 0 && bl <= 1) return c;
    if (i === PULLBACK_EPS.length) return 0;
    c = Math.max(0, c - Math.max(c * PULLBACK_EPS[i], 1e-15));
  }
  return 0;
}

/** Analytic sRGB gamut cusp (L, C) for unit direction (a, b). */
export function findCuspUnit(a: number, b: number): { l: number; c: number } {
  const S = computeMaxSaturation(a, b);
  const Sa = S * a;
  const Sb = S * b;
  const l_ = 1 + 0.3963377774 * Sa + 0.2158037573 * Sb;
  const m_ = 1 - 0.1055613458 * Sa - 0.0638541728 * Sb;
  const s_ = 1 - 0.0894841775 * Sa - 1.291485548 * Sb;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const L = Math.cbrt(1 / (r > g ? (r > bl ? r : bl) : g > bl ? g : bl));
  return { l: L, c: pullBackToGamut(L, L * S, a, b) };
}

/** Exact max in-gamut chroma at lightness `L` along unit direction `(a, b)`. */
export function maxChromaForUnit(L: number, a: number, b: number): number {
  if (L <= 0 || L >= 1) return 0;
  const S = computeMaxSaturation(a, b);
  const kL = 0.3963377774 * a + 0.2158037573 * b;
  const kM = -0.1055613458 * a - 0.0638541728 * b;
  const kS = -0.0894841775 * a - 1.291485548 * b;
  const cl_ = 1 + S * kL;
  const cm_ = 1 + S * kM;
  const cs_ = 1 + S * kS;
  const cl = cl_ * cl_ * cl_;
  const cm = cm_ * cm_ * cm_;
  const cs = cs_ * cs_ * cs_;
  const cr = 4.0767416621 * cl - 3.3077115913 * cm + 0.2309699292 * cs;
  const cg = -1.2684380046 * cl + 2.6097574011 * cm - 0.3413193965 * cs;
  const cb = -0.0041960863 * cl - 0.7034186147 * cm + 1.707614701 * cs;
  const cuspL = Math.cbrt(1 / (cr > cg ? (cr > cb ? cr : cb) : cg > cb ? cg : cb));
  let C: number;
  if (L <= cuspL) {
    C = S * L;
  } else {
    C = (cuspL * S * (1 - L)) / (1 - cuspL);
    for (let i = 0; i < 3; i += 1) {
      const l_ = L + C * kL;
      const m_ = L + C * kM;
      const s_ = L + C * kS;
      const l = l_ * l_ * l_;
      const m = m_ * m_ * m_;
      const s = s_ * s_ * s_;
      const ldt = 3 * kL * l_ * l_;
      const mdt = 3 * kM * m_ * m_;
      const sdt = 3 * kS * s_ * s_;
      const ldt2 = 6 * kL * kL * l_;
      const mdt2 = 6 * kM * kM * m_;
      const sdt2 = 6 * kS * kS * s_;
      const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s - 1;
      const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s - 1;
      const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s - 1;
      let f: number, f1: number, f2: number;
      if (r >= g && r >= bl) {
        f = r;
        f1 = 4.0767416621 * ldt - 3.3077115913 * mdt + 0.2309699292 * sdt;
        f2 = 4.0767416621 * ldt2 - 3.3077115913 * mdt2 + 0.2309699292 * sdt2;
      } else if (g >= bl) {
        f = g;
        f1 = -1.2684380046 * ldt + 2.6097574011 * mdt - 0.3413193965 * sdt;
        f2 = -1.2684380046 * ldt2 + 2.6097574011 * mdt2 - 0.3413193965 * sdt2;
      } else {
        f = bl;
        f1 = -0.0041960863 * ldt - 0.7034186147 * mdt + 1.707614701 * sdt;
        f2 = -0.0041960863 * ldt2 - 0.7034186147 * mdt2 + 1.707614701 * sdt2;
      }
      C -= (f * f1) / (f1 * f1 - 0.5 * f * f2);
    }
  }
  return pullBackToGamut(L, C, a, b);
}

/** Keeps lightness and hue, pulling out-of-gamut chroma back to the sRGB boundary. */
export function gamutMapOklch(color: OklchColor): RgbColor {
  const L = color.l;
  if (!Number.isFinite(L)) {
    return { r: 0, g: 0, b: 0 };
  }
  const safeC = color.c > 0 && Number.isFinite(color.h) ? color.c : 0;
  const rad = safeC > 0 ? color.h * DEG_TO_RAD : 0;
  const cosH = Math.cos(rad);
  const sinH = Math.sin(rad);
  const a = safeC * cosH;
  const b = safeC * sinH;
  let l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  let m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  let s_ = L - 0.0894841775 * a - 1.291485548 * b;
  let l = l_ * l_ * l_;
  let m = m_ * m_ * m_;
  let s = s_ * s_ * s_;
  let r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  let g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  let bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  if (r >= 0 && r <= 1 && g >= 0 && g <= 1 && bl >= 0 && bl <= 1) {
    return { r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(bl) };
  }
  const kL = 0.3963377774 * cosH + 0.2158037573 * sinH;
  const kM = -0.1055613458 * cosH - 0.0638541728 * sinH;
  const kS = -0.0894841775 * cosH - 1.291485548 * sinH;
  let low = 0;
  // sRGB max chroma is < 0.33 across all hues, so capping extreme/infinite chroma at 0.5
  // preserves precision without altering bisection on normal chroma values <= 0.5.
  let high = safeC > 0.5 ? 0.5 : safeC;
  const baseL = L * L * L;
  let bestR = 4.0767416621 * baseL - 3.3077115913 * baseL + 0.2309699292 * baseL;
  let bestG = -1.2684380046 * baseL + 2.6097574011 * baseL - 0.3413193965 * baseL;
  let bestB = -0.0041960863 * baseL - 0.7034186147 * baseL + 1.707614701 * baseL;
  for (let step = 0; step < 20; step += 1) {
    const mid = (low + high) * 0.5;
    l_ = L + mid * kL;
    m_ = L + mid * kM;
    s_ = L + mid * kS;
    l = l_ * l_ * l_;
    m = m_ * m_ * m_;
    s = s_ * s_ * s_;
    r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    if (r >= 0 && r <= 1 && g >= 0 && g <= 1 && bl >= 0 && bl <= 1) {
      bestR = r;
      bestG = g;
      bestB = bl;
      low = mid;
    } else {
      high = mid;
    }
  }
  return { r: linearToSrgb(bestR), g: linearToSrgb(bestG), b: linearToSrgb(bestB) };
}

/** Maps any hue angle to [0, 360) without losing precision on small positive hues. */
export function normalizeHue(hue: number): number {
  const mod = hue % 360;
  if (mod < 0) {
    const shifted = mod + 360;
    return shifted === 360 ? 0 : shifted;
  }
  return mod === 0 ? 0 : mod;
}

/** Shortest angular distance between two hues, in degrees (0-180). */
export function hueDistance(left: number, right: number): number {
  const distance = Math.abs(left - right) % 360;
  return distance > 180 ? 360 - distance : distance;
}
