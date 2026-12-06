import { PaletteTokenRole, WoodfishPalette } from '@woodfish/theme-core';
import { selectorOf } from '../selectors';
import { CodexPaletteSlug, CodexSettings, findCodexPalette } from '../settings';

const mix = (color: string, percent: number, base = 'transparent'): string =>
  `color-mix(in oklab, ${color} ${percent}%, ${base})`;

const ANSI_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const HLJS_ROLES: ReadonlyArray<readonly [PaletteTokenRole, readonly string[]]> = [
  ['keyword', ['.hljs-keyword', '.hljs-doctag']],
  ['function', ['.hljs-title.function_']],
  ['type', ['.hljs-title.class_', '.hljs-type', '.hljs-built_in']],
  ['parameter', ['.hljs-params']],
  ['property', ['.hljs-property', '.hljs-attr']],
  ['variable', ['.hljs-variable', '.hljs-template-variable', '.hljs-subst']],
  ['self', ['.hljs-variable.language_']],
  ['number', ['.hljs-number', '.hljs-literal']],
  ['string', ['.hljs-string', '.hljs-addition']],
  ['regexp', ['.hljs-regexp']],
  ['escape', ['.hljs-char.escape_']],
  ['decorator', ['.hljs-meta']],
  ['tag', ['.hljs-tag', '.hljs-name', '.hljs-selector-tag']],
  ['attribute', ['.hljs-attribute', '.hljs-selector-attr', '.hljs-selector-class']],
  ['operator', ['.hljs-operator']],
  ['punctuation', ['.hljs-punctuation']],
  ['comment', ['.hljs-comment', '.hljs-quote']],
  ['invalid', ['.hljs-deletion']],
];

const varsCache = new WeakMap<WoodfishPalette, Record<string, string>>();
const modeCssCache = new Map<string, string>();

const ringStops = (palette: WoodfishPalette): string => {
  const stops = palette.meta.tabBorderGradient.match(/#[0-9a-f]{3,8}/gi) ?? [palette.ui.accent];
  return [...stops, stops[0]].join(', ');
};

export function buildPaletteVariables(palette: WoodfishPalette): Record<string, string> {
  const cached = varsCache.get(palette);
  if (cached) return { ...cached };
  const { ui, tokens } = palette;
  const dark = palette.type === 'dark';
  const ink = (pct: number): string => mix(ui.fg, pct);
  const raised = (pct: number): string => mix(ui.fg, pct, ui.bg);
  const by = (d: string, l: string): string => (dark ? d : l);
  const selection = mix(ui.accent, dark ? 34 : 24);
  const userMessage = mix(ui.accent, dark ? 12 : 10, ui.bgWidget);

  const vars: Record<string, string> = {
    '--codex-base-accent': ui.accent,
    '--codex-base-ink': ui.fg,
    '--codex-base-surface': ui.bg,
    '--app-color-background-shell': ui.bgDeep,
    '--app-color-background-surface': ui.bg,
    '--app-color-background-surface-under': ui.bgDeep,
    '--app-color-background-editor-opaque': by(raised(6), ui.bgWidget),
    '--app-color-background-elevated-primary': ui.bgWidget,
    '--app-color-background-elevated-primary-opaque': ui.bgWidget,
    '--app-color-background-elevated-secondary': by(ink(3), ui.bgWidget),
    '--app-color-background-elevated-secondary-opaque': by(raised(6), ui.bgWidget),
    '--app-color-background-elevated-tertiary-opaque': by(raised(6), ui.bgAlt),
    '--app-color-background-control': by(raised(8), ui.bgWidget),
    '--color-background-control-opaque': by(raised(8), ui.bgWidget),
    '--color-background-callout-surface': ui.bgWidget,
    '--color-background-panel': by(raised(4), ui.bgWidget),
    '--color-background-composer-action-bar': by(raised(6), ui.bgAlt),
    '--color-background-mode-toggle-track': by(ink(7), ui.bgAlt),
    '--color-background-mode-toggle-selected': by(raised(8), ui.bgWidget),
    '--app-color-background-application-menu': by(raised(3), ui.bgAlt),
    '--app-color-foreground-application-menu': ui.fg,
    '--app-color-simple-scrim': ink(10),
    '--app-color-accent-blue': ui.accent,
    '--app-color-accent-purple': ui.accent2,
    '--app-color-icon-accent': ui.accent,
    '--app-color-text-accent': ui.accent,
    '--app-color-text-on-accent': ui.accentFg,
    '--app-color-text-unread-badge': ui.accentFg,
    '--app-color-background-accent': mix(ui.accent, dark ? 14 : 6, ui.bg),
    '--app-color-background-accent-hover': mix(ui.accent, dark ? 18 : 9, ui.bg),
    '--app-color-background-accent-active': mix(ui.accent, dark ? 22 : 12, ui.bg),
    '--app-color-border-focus': ui.accent,
    '--color-background-composer-primary': ui.accent,
    '--color-text-composer-primary': ui.accentFg,
    '--color-background-accent-action': ui.accent,
    '--color-text-accent-action': ui.accentFg,
    '--color-image-generation-accent': ui.accent,
    '--color-background-text-selection': selection,
    '--color-background-attribution-highlight': selection,
    '--color-background-user-message': userMessage,
    '--color-background-user-message-compact': userMessage,
    '--color-text-user-message': ui.fg,
    '--app-color-text-foreground': ui.fg,
    '--app-color-text-foreground-secondary': ui.fgMuted,
    '--app-color-text-foreground-tertiary': ui.fgSubtle,
    '--app-color-text-secondary': ui.fgMuted,
    '--app-color-icon-primary': mix(ui.fg, 90),
    '--app-color-icon-secondary': ui.fgMuted,
    '--app-color-icon-tertiary': ui.fgSubtle,
    '--app-color-text-button-primary': ui.bg,
    '--app-color-text-button-secondary': ui.fg,
    '--app-color-text-button-tertiary': ui.fgSubtle,
    '--app-color-border': ui.border,
    '--app-color-border-light': mix(ui.border, 60),
    '--app-color-border-heavy': ink(16),
    '--app-color-border-application-menu-separator': ink(dark ? 26 : 12),
    '--color-border-mode-toggle-selected': ui.border,
    '--app-color-accent-green': ui.success,
    '--app-color-accent-red': ui.error,
    '--app-color-accent-orange': ui.warning,
    '--app-color-accent-yellow': ui.warning,
    '--app-color-text-success': ui.success,
    '--app-color-text-error': ui.error,
    '--app-color-text-warning': ui.warning,
    '--app-color-icon-success': ui.success,
    '--app-color-icon-error': ui.error,
    '--app-color-icon-warning': ui.warning,
    '--app-color-decoration-added': ui.success,
    '--app-color-decoration-deleted': ui.error,
    '--app-color-decoration-modified': ui.warning,
    '--app-color-editor-added': mix(ui.success, dark ? 20 : 15),
    '--app-color-editor-deleted': mix(ui.error, dark ? 20 : 15),
    '--color-codex-syntax-keyword': tokens.keyword,
    '--color-codex-syntax-string': tokens.string,
    '--color-codex-syntax-comment': tokens.comment,
    '--color-codex-syntax-variable': tokens.variable,
    '--color-codex-syntax-name': tokens.function,
    '--color-codex-syntax-literal': tokens.number,
    '--color-codex-syntax-attribute': tokens.attribute,
    '--color-codex-syntax-error': tokens.invalid,
    '--color-codex-terminal-background': ui.bg,
    '--color-codex-terminal-foreground': ui.fg,
    '--color-codex-terminal-selection': mix(ui.accent, 30),
    '--color-codex-terminal-selection-inactive': mix(ui.accent, 18),
    '--woodfish-codex-accent-2': ui.accent2,
    '--woodfish-codex-tab-gradient': palette.meta.tabBorderGradient,
    '--woodfish-codex-ring-stops': ringStops(palette),
  };
  palette.ansi.forEach((c, i) => {
    vars[`--color-codex-terminal-ansi-${i < 8 ? '' : 'bright-'}${ANSI_NAMES[i % 8]}`] = c;
  });
  varsCache.set(palette, vars);
  return { ...vars };
}

const block = (selector: string, variables: Record<string, string>): string =>
  `${selector} {\n${Object.entries(variables)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n')}\n}`;

export const buildChromeCss = (palette: WoodfishPalette, mode: 'dark' | 'light'): string =>
  `[data-theme="${mode}"] body {\n  background-color: ${mix(palette.ui.bgDeep, 78)};\n}`;

export function buildHljsRoleCss(palette: WoodfishPalette, mode: 'dark' | 'light'): string {
  const scope = `[data-theme="${mode}"] [data-code-block-source="true"]`;
  return HLJS_ROLES.map(
    ([role, cls]) =>
      `${cls.map((n) => `${scope} ${n}`).join(',\n')} {\n  color: ${palette.tokens[role]};\n}`
  ).join('\n');
}

export function buildDotCss(mode: 'dark' | 'light'): string {
  const scope = `[data-woodfish-codex][data-theme="${mode}"]`;
  return [
    [
      `${scope} ${selectorOf('dotUserBubble')} {`,
      '  background: var(--color-background-user-message);',
      '  color: var(--color-text-user-message);',
      '}',
    ].join('\n'),
    [
      `${scope} ${selectorOf('dotInlineCode')} {`,
      '  background: color-mix(in srgb, var(--color-background-secondary-ghost-hover) 60%, var(--color-text) 6%);',
      '  color: inherit;',
      '  -webkit-text-fill-color: inherit;',
      '}',
    ].join('\n'),
  ].join('\n\n');
}

export function buildPaletteCss(palette: CodexSettings['palette']): string {
  const parts: string[] = [];
  for (const [mode, slug] of [
    ['dark', palette.dark],
    ['light', palette.light],
  ] as Array<['dark' | 'light', CodexPaletteSlug | null]>) {
    if (!slug) continue;
    const woodfish = findCodexPalette(slug);
    const key = `${mode}:${woodfish.slug}`;
    let css = modeCssCache.get(key);
    if (css === undefined) {
      css = [
        block(`[data-theme="${mode}"]`, buildPaletteVariables(woodfish)),
        buildChromeCss(woodfish, mode),
        buildHljsRoleCss(woodfish, mode),
        buildDotCss(mode),
      ].join('\n\n');
      modeCssCache.set(key, css);
    }
    parts.push(css);
  }
  return parts.join('\n\n');
}
