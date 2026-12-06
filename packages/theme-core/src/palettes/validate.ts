import { contrastRatio } from '../color/contrast';
import { hueDistance, normalizeHue, rgbToOklch } from '../color/oklch';
import { requireCssColor } from '../color/parse';
import { OklchColor, RgbColor, RgbaColor } from '../color/types';
import { NEUTRAL_CHROMA_THRESHOLD } from '../gradient/tokenGradient';
import { PaletteTokenRole, WoodfishPalette } from './types';

/** WCAG 2.1 AA contrast floor for normal text and syntax tokens. */
export const MIN_TOKEN_CONTRAST = 4.5;
/** WCAG 2.1 contrast floor for quieter comments, line numbers and non-text UI indicators. */
export const MIN_COMMENT_CONTRAST = 3;
/** WCAG 2.1 AA contrast floor for primary, muted, diagnostic and button UI text. */
export const MIN_UI_TEXT_CONTRAST = 4.5;
/** WCAG 2.1 contrast floor for subtle labels, focus indicators and muted terminal hints. */
export const MIN_UI_SUBTLE_CONTRAST = 3;
/** Keyword and variable must be told apart by hue (issue #6). */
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

/** Composites `foreground` over an opaque `background` in sRGB. */
function compositeOver(foreground: RgbaColor, background: RgbColor): RgbColor {
  const alpha = foreground.alpha;
  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha),
  };
}

/** OKLCH of a palette color with the hue normalized to [0, 360). */
export function paletteOklch(color: string): OklchColor {
  const oklch = rgbToOklch(requireCssColor(color));
  return { ...oklch, h: normalizeHue(oklch.h) };
}

/**
 * WCAG 2.x contrast ratio between two palette colors.
 * When `left` carries alpha, it is composited over `right` first.
 */
export function paletteContrast(left: string, right: string): number {
  const rightRgb = requireCssColor(right);
  const leftRgb = requireCssColor(left);
  const resolvedLeft = leftRgb.alpha < 1 ? compositeOver(leftRgb, rightRgb) : leftRgb;
  return contrastRatio(resolvedLeft, rightRgb);
}

export function paletteHueDistance(left: string, right: string): number {
  return hueDistance(paletteOklch(left).h, paletteOklch(right).h);
}

function checkContrast(
  problems: string[],
  label: string,
  foreground: string,
  background: string,
  minimum: number
): void {
  const ratio = paletteContrast(foreground, background);
  if (ratio < minimum) {
    problems.push(
      `${label} ${foreground} on ${background} contrast ${ratio.toFixed(2)} < ${minimum}`
    );
  }
}

function checkUiReadability(palette: WoodfishPalette, problems: string[]): void {
  const { ui } = palette;
  for (const surface of SURFACE_ROLES) {
    checkContrast(problems, `ui.fg/${surface}`, ui.fg, ui[surface], MIN_UI_TEXT_CONTRAST);
    checkContrast(problems, `ui.fgMuted/${surface}`, ui.fgMuted, ui[surface], MIN_UI_TEXT_CONTRAST);
    checkContrast(
      problems,
      `ui.fgSubtle/${surface}`,
      ui.fgSubtle,
      ui[surface],
      MIN_UI_SUBTLE_CONTRAST
    );
  }
  checkContrast(problems, 'ui.accentFg/accent', ui.accentFg, ui.accent, MIN_UI_TEXT_CONTRAST);
  checkContrast(problems, 'ui.accent/bg', ui.accent, ui.bg, MIN_UI_SUBTLE_CONTRAST);
  checkContrast(problems, 'ui.accent/bgAlt', ui.accent, ui.bgAlt, MIN_UI_SUBTLE_CONTRAST);
  for (const role of DIAGNOSTIC_ROLES) {
    for (const surface of ['bg', 'bgAlt', 'bgWidget'] as const) {
      checkContrast(problems, `ui.${role}/${surface}`, ui[role], ui[surface], MIN_UI_TEXT_CONTRAST);
    }
  }
  const baseBg = requireCssColor(ui.bg);
  const fgRgb = requireCssColor(ui.fg);
  for (const overlay of ['selection', 'findMatch'] as const) {
    const surface = compositeOver(requireCssColor(ui[overlay]), baseBg);
    const ratio = contrastRatio(fgRgb, surface);
    if (ratio < MIN_UI_TEXT_CONTRAST) {
      problems.push(
        `ui.fg/${overlay} ${ui.fg} on ${ui[overlay]} contrast ${ratio.toFixed(2)} < ${MIN_UI_TEXT_CONTRAST}`
      );
    }
  }
  palette.ansi.forEach((color, index) => {
    if (index === 0) {
      return;
    }
    const minimum = index === 8 ? MIN_UI_SUBTLE_CONTRAST : MIN_UI_TEXT_CONTRAST;
    checkContrast(problems, `ansi[${index}]/bgAlt`, color, ui.bgAlt, minimum);
  });
}

/**
 * Checks readability rules every original Woodfish palette must satisfy.
 * Returns human-readable problems; an empty list means the palette passes.
 */
export function validatePalette(palette: WoodfishPalette): string[] {
  const problems: string[] = [];
  const background = palette.ui.bg;
  const tokenEntries = Object.entries(palette.tokens) as Array<[PaletteTokenRole, string]>;
  for (const [role, color] of tokenEntries) {
    const minimum = role === 'comment' ? MIN_COMMENT_CONTRAST : MIN_TOKEN_CONTRAST;
    const ratio = paletteContrast(color, background);
    if (ratio < minimum) {
      problems.push(`${role} ${color} contrast ${ratio.toFixed(2)} < ${minimum}`);
    }
  }

  checkUiReadability(palette, problems);

  const { keyword, variable } = palette.tokens;
  const variableIsNeutral = paletteOklch(variable).c < NEUTRAL_CHROMA_THRESHOLD;
  const keywordVariableDistance = paletteHueDistance(keyword, variable);
  if (!variableIsNeutral && keywordVariableDistance < MIN_KEYWORD_VARIABLE_HUE_DISTANCE) {
    problems.push(
      `keyword/variable hue distance ${keywordVariableDistance.toFixed(1)}° < ${MIN_KEYWORD_VARIABLE_HUE_DISTANCE}°`
    );
  }

  for (const [left, right] of SIMILAR_ROLE_PAIRS) {
    const distance = paletteHueDistance(palette.tokens[left], palette.tokens[right]);
    const lightness = Math.abs(
      paletteOklch(palette.tokens[left]).l - paletteOklch(palette.tokens[right]).l
    );
    if (distance < 25 && lightness < 0.08) {
      problems.push(
        `${left}/${right} too similar (hue ${distance.toFixed(1)}°, ΔL ${lightness.toFixed(3)})`
      );
    }
  }
  return problems;
}
