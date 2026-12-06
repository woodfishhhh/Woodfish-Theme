import { contrastRatio, relativeLuminance } from '../color/contrast';
import { hueDistance, normalizeHue, rgbToOklch } from '../color/oklch';
import { requireCssColor } from '../color/parse';
import { OklchColor, RgbColor, RgbaColor } from '../color/types';
import { NEUTRAL_CHROMA_THRESHOLD } from '../gradient/tokenGradient';
import { PaletteTokenRole, WoodfishPalette } from './types';

export const MIN_TOKEN_CONTRAST = 4.5;
export const MIN_COMMENT_CONTRAST = 3;
export const MIN_UI_TEXT_CONTRAST = 4.5;
export const MIN_UI_SUBTLE_CONTRAST = 3;
export const MIN_KEYWORD_VARIABLE_HUE_DISTANCE = 40;

const SIMILAR_ROLE_PAIRS: ReadonlyArray<readonly [PaletteTokenRole, PaletteTokenRole]> = [
  ['keyword', 'function'],
  ['keyword', 'storage'],
  ['function', 'type'],
  ['string', 'type'],
  ['number', 'parameter'],
];

const SURFACE_ROLES = ['bg', 'bgAlt', 'bgDeep', 'bgWidget'] as const;
const DIAGNOSTIC_ROLES = ['error', 'warning', 'info', 'success'] as const;

function compositeOver(fg: RgbaColor, bg: RgbColor): RgbColor {
  const a = fg.alpha;
  const inv = 1 - a;
  return { r: fg.r * a + bg.r * inv, g: fg.g * a + bg.g * inv, b: fg.b * a + bg.b * inv };
}

function lumRatio(a: number, b: number): number {
  return a > b ? (a + 0.05) / (b + 0.05) : (b + 0.05) / (a + 0.05);
}

/** OKLCH of a palette color with the hue normalized to [0, 360). */
export function paletteOklch(color: string): OklchColor {
  const oklch = rgbToOklch(requireCssColor(color));
  return { l: oklch.l, c: oklch.c, h: normalizeHue(oklch.h) };
}

/** WCAG 2.x contrast ratio between two palette colors (composites translucent `left` over `right`). */
export function paletteContrast(left: string, right: string): number {
  const rightRgb = requireCssColor(right);
  const leftRgb = requireCssColor(left);
  return contrastRatio(leftRgb.alpha < 1 ? compositeOver(leftRgb, rightRgb) : leftRgb, rightRgb);
}

export function paletteHueDistance(left: string, right: string): number {
  return hueDistance(paletteOklch(left).h, paletteOklch(right).h);
}

/** Checks readability rules every original Woodfish palette must satisfy. */
export function validatePalette(palette: WoodfishPalette): string[] {
  const problems: string[] = [];
  const { ui, tokens } = palette;
  const lumCache = new Map<string, number>();
  const rgbCache = new Map<string, RgbaColor>();
  const getRgb = (c: string): RgbaColor => {
    let v = rgbCache.get(c);
    if (!v) {
      v = requireCssColor(c);
      rgbCache.set(c, v);
    }
    return v;
  };
  const getLum = (c: string): number => {
    let v = lumCache.get(c);
    if (v === undefined) {
      v = relativeLuminance(getRgb(c));
      lumCache.set(c, v);
    }
    return v;
  };
  const check = (label: string, fg: string, bg: string, min: number): void => {
    const fgRgb = getRgb(fg);
    const ratio =
      fgRgb.alpha < 1
        ? contrastRatio(compositeOver(fgRgb, getRgb(bg)), getRgb(bg))
        : lumRatio(getLum(fg), getLum(bg));
    if (ratio < min) {
      problems.push(`${label} ${fg} on ${bg} contrast ${ratio.toFixed(2)} < ${min}`);
    }
  };

  const bgLum = getLum(ui.bg);
  const bgRgb = getRgb(ui.bg);
  for (const [role, color] of Object.entries(tokens) as Array<[PaletteTokenRole, string]>) {
    const min = role === 'comment' ? MIN_COMMENT_CONTRAST : MIN_TOKEN_CONTRAST;
    const cRgb = getRgb(color);
    const ratio =
      cRgb.alpha < 1
        ? contrastRatio(compositeOver(cRgb, bgRgb), bgRgb)
        : lumRatio(getLum(color), bgLum);
    if (ratio < min) problems.push(`${role} ${color} contrast ${ratio.toFixed(2)} < ${min}`);
  }

  for (const surface of SURFACE_ROLES) {
    check(`ui.fg/${surface}`, ui.fg, ui[surface], MIN_UI_TEXT_CONTRAST);
    check(`ui.fgMuted/${surface}`, ui.fgMuted, ui[surface], MIN_UI_TEXT_CONTRAST);
    check(`ui.fgSubtle/${surface}`, ui.fgSubtle, ui[surface], MIN_UI_SUBTLE_CONTRAST);
  }
  check('ui.accentFg/accent', ui.accentFg, ui.accent, MIN_UI_TEXT_CONTRAST);
  check('ui.accent/bg', ui.accent, ui.bg, MIN_UI_SUBTLE_CONTRAST);
  check('ui.accent/bgAlt', ui.accent, ui.bgAlt, MIN_UI_SUBTLE_CONTRAST);
  for (const role of DIAGNOSTIC_ROLES) {
    check(`ui.${role}/bg`, ui[role], ui.bg, MIN_UI_TEXT_CONTRAST);
    check(`ui.${role}/bgAlt`, ui[role], ui.bgAlt, MIN_UI_TEXT_CONTRAST);
    check(`ui.${role}/bgWidget`, ui[role], ui.bgWidget, MIN_UI_TEXT_CONTRAST);
  }
  const fgLum = getLum(ui.fg);
  for (const overlay of ['selection', 'findMatch'] as const) {
    const surface = compositeOver(getRgb(ui[overlay]), bgRgb);
    const ratio = lumRatio(fgLum, relativeLuminance(surface));
    if (ratio < MIN_UI_TEXT_CONTRAST) {
      problems.push(
        `ui.fg/${overlay} ${ui.fg} on ${ui[overlay]} contrast ${ratio.toFixed(2)} < ${MIN_UI_TEXT_CONTRAST}`
      );
    }
  }
  for (let i = 1; i < palette.ansi.length; i += 1) {
    check(
      `ansi[${i}]/bgAlt`,
      palette.ansi[i],
      ui.bgAlt,
      i === 8 ? MIN_UI_SUBTLE_CONTRAST : MIN_UI_TEXT_CONTRAST
    );
  }

  const oklchCache = new Map<string, OklchColor>();
  const getOklch = (c: string): OklchColor => {
    let v = oklchCache.get(c);
    if (!v) {
      const o = rgbToOklch(getRgb(c));
      v = { l: o.l, c: o.c, h: normalizeHue(o.h) };
      oklchCache.set(c, v);
    }
    return v;
  };
  const kwOklch = getOklch(tokens.keyword);
  const varOklch = getOklch(tokens.variable);
  const kvDist = hueDistance(kwOklch.h, varOklch.h);
  if (varOklch.c >= NEUTRAL_CHROMA_THRESHOLD && kvDist < MIN_KEYWORD_VARIABLE_HUE_DISTANCE) {
    problems.push(
      `keyword/variable hue distance ${kvDist.toFixed(1)}° < ${MIN_KEYWORD_VARIABLE_HUE_DISTANCE}°`
    );
  }
  for (const [left, right] of SIMILAR_ROLE_PAIRS) {
    const lo = getOklch(tokens[left]);
    const ro = getOklch(tokens[right]);
    const dist = hueDistance(lo.h, ro.h);
    const dL = Math.abs(lo.l - ro.l);
    if (dist < 25 && dL < 0.08) {
      problems.push(`${left}/${right} too similar (hue ${dist.toFixed(1)}°, ΔL ${dL.toFixed(3)})`);
    }
  }
  return problems;
}
