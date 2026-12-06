import {
  RgbColor,
  WoodfishPalette,
  contrastRatio,
  oklchToRgb,
  requireCssColor,
  rgbToOklch,
} from '@woodfish/theme-core';
import { modeScope, selectorOf } from '../selectors';
import { DshMode, DshSettings, findDshPalette } from '../settings';

const mix = (color: string, percent: number, base = 'transparent'): string =>
  `color-mix(in oklab, ${color} ${percent}%, ${base})`;

function oklabMixRgb(left: RgbColor, percent: number, right: RgbColor): RgbColor {
  const c1 = rgbToOklch(left);
  const c2 = rgbToOklch(right);
  const a1 = c1.c * Math.cos((c1.h * Math.PI) / 180);
  const b1 = c1.c * Math.sin((c1.h * Math.PI) / 180);
  const a2 = c2.c * Math.cos((c2.h * Math.PI) / 180);
  const b2 = c2.c * Math.sin((c2.h * Math.PI) / 180);
  const p = percent / 100;
  const L = c1.l * p + c2.l * (1 - p);
  const a = a1 * p + a2 * (1 - p);
  const b = b1 * p + b2 * (1 - p);
  return oklchToRgb({
    l: L,
    c: Math.hypot(a, b),
    h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
  });
}

function ensureContrastOn(
  color: string,
  fallback: string,
  surface: RgbColor,
  minRatio = 4.5
): string {
  const baseRgb = requireCssColor(color);
  if (contrastRatio(baseRgb, surface) >= minRatio) return color;
  const fallbackRgb = requireCssColor(fallback);
  for (let pct = 95; pct >= 5; pct -= 5) {
    if (contrastRatio(oklabMixRgb(baseRgb, pct, fallbackRgb), surface) >= minRatio) {
      return mix(color, pct, fallback);
    }
  }
  return fallback;
}

function pickContrastForeground(
  background: string,
  candidates: readonly string[],
  minRatio = 4.5
): string {
  const surface = requireCssColor(background);
  let best = candidates[0];
  let bestRatio = contrastRatio(requireCssColor(best), surface);
  if (bestRatio >= minRatio) return best;
  for (let i = 1; i < candidates.length; i += 1) {
    const ratio = contrastRatio(requireCssColor(candidates[i]), surface);
    if (ratio > bestRatio) {
      best = candidates[i];
      bestRatio = ratio;
    }
  }
  return best;
}

const varsCache = new WeakMap<WoodfishPalette, Record<string, string>>();
const modeCssCache = new Map<string, string>();

/** Full dsh token map overridden by a Woodfish palette. */
export function buildPaletteVariables(palette: WoodfishPalette): Record<string, string> {
  const cached = varsCache.get(palette);
  if (cached) return { ...cached };
  const { tokens, ui } = palette;
  const dark = palette.type === 'dark';
  const ink = (pct: number): string => mix(ui.fg, pct);
  const raised = (pct: number): string => mix(ui.fg, pct, ui.bg);
  const by = (d: string, l: string): string => (dark ? d : l);
  const codeBlock = by(raised(3), ui.bgAlt);
  const floating = by(raised(12), mix(ui.fg, 92, ui.bg));
  const onFloating = by(ui.fg, ui.bg);
  const floatingRgb = oklabMixRgb(requireCssColor(ui.fg), dark ? 12 : 92, requireCssColor(ui.bg));
  const layer1 = by(raised(4), ui.bgWidget);
  const layer2 = by(raised(7), ui.bgWidget);
  const layer3 = by(raised(10), ui.bgWidget);
  const thinkSel = by(raised(7), raised(3));

  const vars: Record<string, string> = {
    '--dsw-alias-bg-base': ui.bg,
    '--dsw-alias-bg-document-preview': ui.bg,
    '--dsw-alias-label-document-preview': ui.fgMuted,
    '--dsw-alias-bg-document-selection': mix(ui.accent, dark ? 34 : 24),
    '--dsw-alias-bg-layer-1': layer1,
    '--dsw-alias-bg-layer-2': layer2,
    '--dsw-alias-bg-layer-3': layer3,
    '--dsw-alias-bg-overlay': by(raised(18), raised(10)),
    '--dsw-alias-bg-module-platform': by(raised(10), raised(3)),
    '--dsw-alias-bg-multi-select': by(raised(10), raised(3)),
    '--dsw-alias-bg-skeleton': ink(6),
    '--dsw-alias-bg-mask-drop': mix(ui.bg, 70),
    '--dsw-alias-bg-mask-1': mix(ui.bg, dark ? 56 : 36),
    '--dsw-alias-bg-mask-2': mix(ui.bg, dark ? 68 : 48),
    '--dsw-alias-bg-mask-3': mix(ui.bg, dark ? 78 : 58),
    '--dsw-alias-card-fill': by(raised(5), raised(2)),
    '--dsw-alias-card-fill-hover': by(raised(8), raised(4)),
    '--dsw-alias-card-tile-fill': by(ink(5), mix(ui.bg, 50)),
    '--dsw-alias-settings-card-fill': layer2,
    '--dsw-alias-settings-card-stroke': ink(16),
    '--dsw-alias-turn-trigger-bg': by(raised(6), raised(3)),
    '--dsw-alias-turn-trigger-bg-hover': by(raised(10), raised(6)),
    '--dsw-alias-tooltip-key-bg': by(ink(14), ink(10)),
    '--dsw-specific-guide-hero': by(raised(14), raised(8)),
    '--dsw-specific-sidebar-right-flash': mix(ui.accent, dark ? 22 : 16),
    '--dsw-specific-file-upload-track': ink(10),
    '--dsw-linear-gradient-think': `linear-gradient(180deg, ${ui.bg} 20.19%, ${mix(ui.bg, 0)} 100%)`,
    '--dsw-linear-think-select': `linear-gradient(180deg, ${thinkSel} 20.19%, ${mix(thinkSel, 0)} 100%)`,
    '--dsw-specific-sidebar-fill': ui.bgAlt,
    '--dsw-specific-sidebar-tint': mix(ui.bgAlt, dark ? 78 : 82),
    '--dsw-specific-sidebar-nav-item-active': by(raised(10), raised(7)),
    '--dsw-specific-sidebar-nav-item-active-accent': mix(ui.accent, dark ? 22 : 14, ui.bgAlt),
    '--dsw-specific-input-major': by(raised(5), ui.bgWidget),
    '--dsw-specific-login-input': by(raised(3), raised(2)),
    '--dsw-specific-selector': by(raised(10), raised(5)),
    '--dsw-specific-tip': by(raised(10), raised(4)),
    '--dsw-specific-bubble': mix(ui.accent, dark ? 18 : 12, ui.bg),
    '--dsw-specific-bubble-highlight': mix(ui.accent, dark ? 30 : 22, ui.bg),
    '--dsw-menu-surface-fill': mix(ui.bgWidget, dark ? 70 : 76),
    '--dsw-alias-menu-group-header-fill': mix(ui.bgWidget, 94),
    '--dsw-alias-brand-primary': ui.fg,
    '--dsw-alias-brand-primary-invert': ui.bg,
    '--dsw-alias-brand-text': ui.fg,
    '--dsw-alias-brand-primary-new-colorprimary-new-color': ui.accent,
    '--dsw-alias-state-business-primary': ui.accent,
    '--dsw-alias-state-business-secondary': mix(ui.accent, 75, ui.fg),
    '--dsw-alias-state-business-tertiary': mix(ui.accent, dark ? 25 : 15, ui.bg),
    '--dsw-alias-link': ui.info,
    '--dsw-alias-label-deep-diving': mix(ui.accent, 70, ui.fgMuted),
    '--dsw-alias-label-deep-diving-shimmer': mix(ui.accent2, 60, ui.accent),
    '--dsw-alias-button-contrast-fill': by(ui.fg, ui.fgMuted),
    '--dsw-alias-button-elevated-fill': by(raised(12), ui.bgWidget),
    '--dsw-alias-button-floating-fill': by(raised(7), ui.bgWidget),
    '--dsw-alias-button-floating-hover': by(raised(10), raised(4)),
    '--dsw-alias-button-ghost-active-border': ui.fgSubtle,
    '--dsw-alias-button-ghost-active-fill': by(raised(12), raised(6)),
    '--dsw-alias-button-ghost-active-hover': by(raised(16), raised(9)),
    '--dsw-alias-button-info-fill': ui.accent,
    '--dsw-alias-button-info-hover': mix(ui.accent, 85, ui.fg),
    '--dsw-alias-button-primary-dimmed': by(raised(12), raised(6)),
    '--dsw-alias-button-primary-hover': mix(ui.fg, 85, ui.bg),
    '--dsw-alias-button-tool-bar-fill': by(raised(7), ui.bgWidget),
    '--dsw-alias-button-tool-bar-fill-hover': by(raised(11), raised(5)),
    '--dsw-alias-button-tool-bar-fill-active': by(raised(15), raised(9)),
    '--dsw-alias-interactive-bg-hover': ink(8),
    '--dsw-alias-interactive-bg-active': ink(14),
    '--dsw-alias-interactive-bg-hover-accent': ink(24),
    '--dsw-alias-interactive-bg-hover-solid': by(raised(10), raised(5)),
    '--dsw-alias-interactive-bg-hover-danger': mix(ui.error, 14),
    '--dsw-alias-label-primary': ui.fg,
    '--dsw-alias-label-primary-bluish': ui.fg,
    '--dsw-alias-label-primary-dimmed': mix(ui.fg, 90, ui.bg),
    '--dsw-alias-label-primary-foreground': ui.bg,
    '--dsw-alias-label-primary-inverted': ui.bg,
    '--dsw-alias-label-secondary': ui.fgMuted,
    '--dsw-alias-label-tertiary': ui.fgSubtle,
    '--dsw-alias-label-caption': ui.fgSubtle,
    '--dsw-alias-label-dimmed': ui.fgSubtle,
    '--dsw-alias-label-on-color': ui.accentFg,
    '--dsw-alias-label-shimmer': ink(dark ? 45 : 30),
    '--dsw-alias-menu-icon': ui.fgMuted,
    '--dsw-alias-border-l1': ink(6),
    '--dsw-alias-border-l2': ink(12),
    '--dsw-alias-border-l2-darkmode-thin': ink(6),
    '--dsw-alias-border-l3': ink(16),
    '--dsw-alias-border-l4': ink(20),
    '--dsw-alias-border-inverted': by(ink(6), 'transparent'),
    '--dsw-alias-border-inverted2': by(ink(8), 'transparent'),
    '--dsw-alias-border-selected': ui.accent,
    '--dsw-alias-switch-thumb': by(ui.fg, ui.bg),
    '--dsw-alias-scrollbar-bg-l1': ink(18),
    '--dsw-alias-scrollbar-bg-l2': ink(24),
    '--dsw-alias-scrollbar-hover-l1': ink(28),
    '--dsw-alias-scrollbar-hover-l2': ink(34),
    '--dsw-alias-markdown-code-block': codeBlock,
    '--dsw-alias-markdown-code-block-banner': codeBlock,
    '--dsw-alias-markdown-code-segment-selected': by(raised(10), ui.bgWidget),
    '--dsw-alias-markdown-code-segment-unselected': codeBlock,
    '--dsw-alias-markdown-inline-code': by(raised(8), raised(5)),
    '--dsw-alias-markdown-citation': by(raised(10), raised(5)),
    '--dsw-alias-markdown-placeholder': by(raised(6), raised(3)),
    '--dsw-alias-markdown-tag': by(raised(6), raised(4)),
    '--dsw-alias-state-done-primary': ui.accent2,
    '--dsw-alias-state-error-primary': ui.error,
    '--dsw-alias-state-error-secondary': ui.error,
    '--dsw-alias-state-idle-primary': ui.fgSubtle,
    '--dsw-alias-state-success-primary': ui.success,
    '--dsw-alias-state-success-secondary': ui.success,
    '--dsw-alias-state-success-tertiary': mix(ui.success, dark ? 14 : 8, ui.bg),
    '--dsw-alias-state-warn-label': ui.warning,
    '--dsw-alias-state-warn-primary': ui.warning,
    '--dsw-alias-state-warn-secondary': ui.warning,
    '--dsw-alias-state-warn-tertiary': mix(ui.warning, dark ? 14 : 8, ui.bg),
    '--dsw-alias-toast-bg': floating,
    '--dsw-alias-toast-label': onFloating,
    '--dsw-alias-toast-action': ensureContrastOn(ui.info, onFloating, floatingRgb, 4.5),
    '--dsw-alias-tooltip-bg': floating,
    '--dsw-alias-tooltip-label': onFloating,
    '--dsw-alias-hovercard-bg': floating,
    '--dsw-alias-hovercard-label-primary': onFloating,
    '--dsw-alias-hovercard-label-secondary': dark
      ? ensureContrastOn(ui.fgMuted, onFloating, floatingRgb, 4.5)
      : mix(ui.bg, 86, ui.fg),
    '--dsw-alias-hovercard-label-tertiary': dark
      ? ensureContrastOn(ui.fgSubtle, onFloating, floatingRgb, 3)
      : mix(ui.bg, 72, ui.fg),
    '--dsw-alias-hovercard-state-done': ensureContrastOn(ui.accent2, onFloating, floatingRgb, 4.5),
    '--dsw-alias-hovercard-state-error': ensureContrastOn(ui.error, onFloating, floatingRgb, 4.5),
    '--dsw-alias-trajectory-accent': ui.accent,
    '--dsw-alias-chart-messages': ui.info,
    '--dsw-alias-chart-system': ui.fgSubtle,
    '--dsw-alias-chart-tools': ui.accent2,
    '--dsw-alias-json-tree-hover': ink(5),
    '--dsw-alias-json-tree-icon': ui.fgSubtle,
    '--dsw-alias-json-tree-keyword': tokens.keyword,
    '--dsw-alias-json-tree-number': tokens.number,
    '--dsw-alias-json-tree-property': tokens.property,
    '--dsw-alias-json-tree-punctuation': tokens.punctuation,
    '--dsw-alias-json-tree-string': tokens.string,
    '--dsw-alias-illustration-background': by(raised(10), raised(3)),
    '--dsw-alias-illustration-backing': by(raised(20), raised(14)),
    '--dsw-alias-illustration-detail': by(raised(40), raised(14)),
    '--dsw-alias-illustration-inset': by(raised(20), raised(6)),
    '--dsw-alias-illustration-shadow': by(raised(20), raised(6)),
    '--dsw-alias-illustration-surface': by(raised(30), raised(6)),
    '--dsw-alias-onboarding-accent': ui.accent,
    '--dsw-alias-onboarding-card-fill': mix(by(raised(10), ui.bg), 80),
    '--dsw-alias-onboarding-secondary-fill': by(raised(18), ui.bg),
    '--dsw-alias-onboarding-checkbox-border': ink(24),
    '--dsw-gradient-onboarding-bg': `radial-gradient(circle at 20% 20%, ${mix(ui.accent, dark ? 22 : 14, ui.bg)}, ${ui.bg} 70%)`,
    '--dsw-gradient-onboarding-surface': `linear-gradient(135deg, ${layer1}, ${layer2})`,
    '--dsw-alias-code-diff-added': mix(ui.success, dark ? 14 : 12),
    '--dsw-alias-code-diff-deleted': mix(ui.error, dark ? 14 : 12),
    '--dsw-alias-code-diff-added-text': ui.success,
    '--dsw-alias-code-diff-deleted-text': ui.error,
    '--dsw-alias-file-diff-added-bg': mix(ui.success, dark ? 18 : 14, ui.bg),
    '--dsw-alias-file-diff-added-gutter': mix(ui.success, 10, ui.bg),
    '--dsw-alias-file-diff-added-marker': ui.success,
    '--dsw-alias-file-diff-deleted-bg': mix(ui.error, dark ? 18 : 14, ui.bg),
    '--dsw-alias-file-diff-deleted-gutter': mix(ui.error, 10, ui.bg),
    '--dsw-alias-file-diff-deleted-marker': ui.error,
    '--dsw-alias-file-diff-hunk-bg': mix(ui.info, dark ? 14 : 10, ui.bg),
    '--dsw-alias-file-diff-hunk-text': ui.info,
    '--woodfish-dsh-accent-2': ui.accent2,
    '--woodfish-dsh-tab-gradient': palette.meta.tabBorderGradient,
    '--woodfish-dsh-selection': mix(ui.accent, dark ? 34 : 24),
    '--woodfish-dsh-on-error': pickContrastForeground(ui.error, [
      ui.accentFg,
      '#FFFFFF',
      '#000000',
    ]),
  };
  varsCache.set(palette, vars);
  return { ...vars };
}

export function buildShikiVariables(palette: WoodfishPalette): Record<string, string> {
  const { tokens, ui } = palette;
  return {
    '--shiki-background': 'transparent',
    '--shiki-foreground': ui.fg,
    '--shiki-token-keyword': tokens.keyword,
    '--shiki-token-function': tokens.function,
    '--shiki-token-parameter': tokens.parameter,
    '--shiki-token-constant': tokens.number,
    '--shiki-token-string': tokens.string,
    '--shiki-token-string-expression': tokens.string,
    '--shiki-token-comment': tokens.comment,
    '--shiki-token-punctuation': tokens.punctuation,
    '--shiki-token-link': tokens.tag,
  };
}

const block = (selector: string, variables: Record<string, string>): string =>
  `${selector} {\n${Object.entries(variables)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n')}\n}`;

function buildModeCss(mode: DshMode, slug: string): string {
  const cacheKey = `${mode}:${slug}`;
  const hit = modeCssCache.get(cacheKey);
  if (hit !== undefined) return hit;
  const woodfish = findDshPalette(slug);
  if (!woodfish) return '';
  const scope = modeScope(mode);
  const { ui } = woodfish;
  const dark = woodfish.type === 'dark';
  const css = [
    block(scope, { ...buildPaletteVariables(woodfish), ...buildShikiVariables(woodfish) }),
    block(scope, { 'background-color': ui.bg, color: ui.fg, 'color-scheme': woodfish.type }),
    block(`${scope} ::selection`, {
      'background-color': mix(ui.accent, dark ? 34 : 24),
      color: 'inherit',
    }),
    block(`${scope} ${selectorOf('settingsModal')}`, {
      background: mix(ui.fg, dark ? 7 : 0, dark ? ui.bg : ui.bgWidget),
      'border-color': mix(ui.fg, 16),
    }),
    block(`${scope} :is(input, textarea, select)`, { 'color-scheme': woodfish.type }),
  ].join('\n\n');
  modeCssCache.set(cacheKey, css);
  return css;
}

export function buildPaletteCss(palette: DshSettings['palette']): string {
  const parts: string[] = [];
  for (const mode of ['dark', 'light'] as const) {
    const slug = palette[mode];
    if (slug !== null) {
      const css = buildModeCss(mode, slug);
      if (css) parts.push(css);
    }
  }
  return parts.join('\n\n');
}
