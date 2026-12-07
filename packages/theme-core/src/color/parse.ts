import { RgbaColor } from './types';

export function clamp(value: number, minimum = 0, maximum = 1): number {
  return value >= minimum ? (value <= maximum ? value : maximum) : minimum;
}

function hexVal(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

const parseCache = new Map<string, RgbaColor | null>();
const PARSE_CACHE_LIMIT = 512;

function parseHexFast(trimmed: string): RgbaColor | null {
  const len = trimmed.length;
  if (len === 7 || len === 9) {
    const r1 = hexVal(trimmed.charCodeAt(1));
    const r2 = hexVal(trimmed.charCodeAt(2));
    const g1 = hexVal(trimmed.charCodeAt(3));
    const g2 = hexVal(trimmed.charCodeAt(4));
    const b1 = hexVal(trimmed.charCodeAt(5));
    const b2 = hexVal(trimmed.charCodeAt(6));
    if ((r1 | r2 | g1 | g2 | b1 | b2) < 0) return null;
    if (len === 7) {
      return { r: (r1 << 4) | r2, g: (g1 << 4) | g2, b: (b1 << 4) | b2, alpha: 1 };
    }
    const a1 = hexVal(trimmed.charCodeAt(7));
    const a2 = hexVal(trimmed.charCodeAt(8));
    if ((a1 | a2) < 0) return null;
    return {
      r: (r1 << 4) | r2,
      g: (g1 << 4) | g2,
      b: (b1 << 4) | b2,
      alpha: ((a1 << 4) | a2) / 255,
    };
  }
  if (len === 4 || len === 5) {
    const r = hexVal(trimmed.charCodeAt(1));
    const g = hexVal(trimmed.charCodeAt(2));
    const b = hexVal(trimmed.charCodeAt(3));
    if ((r | g | b) < 0) return null;
    if (len === 4) {
      return { r: r * 17, g: g * 17, b: b * 17, alpha: 1 };
    }
    const a = hexVal(trimmed.charCodeAt(4));
    return a < 0 ? null : { r: r * 17, g: g * 17, b: b * 17, alpha: (a * 17) / 255 };
  }
  return null;
}

/**
 * Parses `#rgb[a]`, `#rrggbb[aa]` and the numeric channels of `rgb()` / `rgba()` as
 * returned by `getComputedStyle`. Returns `null` when no color can be read.
 */
export function parseCssColor(value: string): RgbaColor | null {
  const cached = parseCache.get(value);
  if (cached !== undefined) {
    return cached ? { ...cached } : null;
  }
  const trimmed = value.trim();
  let result: RgbaColor | null = null;
  if (trimmed.charCodeAt(0) === 35) {
    result = parseHexFast(trimmed);
  } else {
    const channels = trimmed.match(/[+-]?(?:\d*\.)?\d+/g);
    if (channels && channels.length >= 3) {
      result = {
        r: clamp(Number(channels[0]), 0, 255),
        g: clamp(Number(channels[1]), 0, 255),
        b: clamp(Number(channels[2]), 0, 255),
        alpha: clamp(channels[3] === undefined ? 1 : Number(channels[3])),
      };
    }
  }
  if (parseCache.size >= PARSE_CACHE_LIMIT) {
    parseCache.clear();
  }
  parseCache.set(value, result);
  return result ? { ...result } : null;
}

/** Like {@link parseCssColor} but throws, for trusted inputs such as palette specs. */
export function requireCssColor(value: string): RgbaColor {
  const parsed = parseCssColor(value);
  if (!parsed) {
    throw new Error(`Invalid color: ${value}`);
  }
  return parsed;
}
