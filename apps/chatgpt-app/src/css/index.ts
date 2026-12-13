import { buildHostCornerCss, prepareCornerRadii } from '@woodfish/renderer-runtime';
import { CODEX_SELECTORS } from '../selectors';
import { CodexCoreView } from '../settings';
import { buildCodeCss } from './effects';
import { buildBackgroundCss } from './background';
import { buildPaletteCss } from './palette';
import { buildTypographyCss } from './typography';

export type CodexStyleName = 'palette' | 'corners' | 'background' | 'code' | 'custom';

export const CODEX_STYLE_NAMES: readonly CodexStyleName[] = Object.freeze([
  'palette',
  'corners',
  'background',
  'code',
  'custom',
]);

const CODEX_RADIUS_TOKENS = [
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  '3xl',
  '4xl',
  'button-action',
  'button-toolbar',
  'form-dialog',
  'token-composer-single-line',
  'token-row',
  'suggestion-menu',
].map((name) => `--radius-${name}`);

const ROUND_SELECTORS = `:where(${CODEX_SELECTORS.circularControls.selectors.join(', ')})`;
const COMPOSER_EXTRA_CSS = prepareCornerRadii(
  `${CODEX_SELECTORS.roundedComposer.selectors.join(', ')} { border-radius: var(--composer-border-radius); }`
);

const cssCache = new Map<string, Record<CodexStyleName, string>>();

/** The core CSS for Codex, keyed by feature; empty strings mean "not mounted". */
export function buildCodexCss(view: CodexCoreView): Record<CodexStyleName, string> {
  const key = JSON.stringify(view);
  const cached = cssCache.get(key);
  if (cached) return { ...cached };
  const paletteCss = [
    buildPaletteCss(view.palette),
    buildTypographyCss(view.fontPreset, view.palette),
  ]
    .filter(Boolean)
    .join('\n\n');
  const built: Record<CodexStyleName, string> = {
    palette: paletteCss,
    corners: view.squircleCorners.enabled
      ? buildHostCornerCss(':root', CODEX_RADIUS_TOKENS, ROUND_SELECTORS, {
          scale: view.squircleCorners.scale,
          shape: view.squircleCorners.shape,
          extraCss: COMPOSER_EXTRA_CSS,
        })
      : '',
    background: buildBackgroundCss(view),
    code: buildCodeCss(view),
    custom: view.customCss.join('\n'),
  };
  if (cssCache.size >= 64) cssCache.clear();
  cssCache.set(key, built);
  return { ...built };
}

export { buildBackgroundCss } from './background';
export { buildDotCss, buildHljsRoleCss, buildPaletteCss, buildPaletteVariables } from './palette';
export { buildCodeCss, buildDiffCss } from './effects';
export { buildPerformanceCss } from './performance';
export { buildTypographyCss } from './typography';
