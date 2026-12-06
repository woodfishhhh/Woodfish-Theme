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

interface ColorEntry {
  rgb: RgbaColor;
  lum: number;
  oklch?: OklchColor;
}

const COLOR_CACHE_MAX = 512;
const colorCache = new Map<string, ColorEntry>();

function colorInfo(color: string): ColorEntry {
  let entry = colorCache.get(color);
  if (entry) return entry;
  const rgb = requireCssColor(color);
  entry = { rgb, lum: relativeLuminance(rgb) };
  if (colorCache.size >= COLOR_CACHE_MAX) colorCache.clear();
  colorCache.set(color, entry);
  return entry;
}

function colorOklch(color: string): OklchColor {
  const entry = colorInfo(color);
  if (!entry.oklch) {
    const o = rgbToOklch(entry.rgb);
    entry.oklch = { l: o.l, c: o.c, h: normalizeHue(o.h) };
  }
  return entry.oklch;
}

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
  return { ...colorOklch(color) };
}

/** WCAG 2.x contrast ratio between two palette colors (composites translucent `left` over `right`). */
export function paletteContrast(left: string, right: string): number {
  const r = colorInfo(right);
  const l = colorInfo(left);
  return l.rgb.alpha < 1
    ? contrastRatio(compositeOver(l.rgb, r.rgb), r.rgb)
    : lumRatio(l.lum, r.lum);
}

export function paletteHueDistance(left: string, right: string): number {
  return hueDistance(colorOklch(left).h, colorOklch(right).h);
}

/** Checks readability rules every original Woodfish palette must satisfy. */
export function validatePalette(palette: WoodfishPalette): string[] {
  const problems: string[] = [];
  const { ui, tokens } = palette;
  const check = (label: string, fg: string, bg: string, min: number): void => {
    const ratio = paletteContrast(fg, bg);
    if (ratio < min) problems.push(`${label} ${fg} on ${bg} contrast ${ratio.toFixed(2)} < ${min}`);
  };

  const bgInfo = colorInfo(ui.bg);
  for (const [role, color] of Object.entries(tokens) as Array<[PaletteTokenRole, string]>) {
    const min = role === 'comment' ? MIN_COMMENT_CONTRAST : MIN_TOKEN_CONTRAST;
    const c = colorInfo(color);
    const ratio =
      c.rgb.alpha < 1
        ? contrastRatio(compositeOver(c.rgb, bgInfo.rgb), bgInfo.rgb)
        : lumRatio(c.lum, bgInfo.lum);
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
  const fgLum = colorInfo(ui.fg).lum;
  for (const overlay of ['selection', 'findMatch'] as const) {
    const ratio = lumRatio(
      fgLum,
      relativeLuminance(compositeOver(colorInfo(ui[overlay]).rgb, bgInfo.rgb))
    );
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

  const kw = colorOklch(tokens.keyword);
  const vr = colorOklch(tokens.variable);
  const kvDist = hueDistance(kw.h, vr.h);
  if (vr.c >= NEUTRAL_CHROMA_THRESHOLD && kvDist < MIN_KEYWORD_VARIABLE_HUE_DISTANCE) {
    problems.push(
      `keyword/variable hue distance ${kvDist.toFixed(1)}° < ${MIN_KEYWORD_VARIABLE_HUE_DISTANCE}°`
    );
  }
  for (const [left, right] of SIMILAR_ROLE_PAIRS) {
    const lo = colorOklch(tokens[left]);
    const ro = colorOklch(tokens[right]);
    const dist = hueDistance(lo.h, ro.h);
    const dL = Math.abs(lo.l - ro.l);
    if (dist < 25 && dL < 0.08) {
      problems.push(`${left}/${right} too similar (hue ${dist.toFixed(1)}°, ΔL ${dL.toFixed(3)})`);
    }
  }
  return problems;
}
