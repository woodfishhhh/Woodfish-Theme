import { DshCoreView } from '../settings';
import { buildBackgroundCss } from './background';
import { buildCornerCss } from './corners';
import { buildCodeCss } from './effects';
import { buildPaletteCss } from './palette';
import { buildTypographyCss } from './typography';

export type DshStyleName = 'palette' | 'corners' | 'background' | 'code' | 'custom';

export const DSH_STYLE_NAMES: readonly DshStyleName[] = Object.freeze([
  'palette',
  'corners',
  'background',
  'code',
  'custom',
]);

const dshCssCache = new Map<string, Record<DshStyleName, string>>();

/** The core CSS for dsh, keyed by feature; empty strings mean "not mounted". */
export function buildDshCss(view: DshCoreView): Record<DshStyleName, string> {
  const key = JSON.stringify(view);
  const cached = dshCssCache.get(key);
  if (cached) return { ...cached };
  const paletteCss = [
    buildPaletteCss(view.palette),
    buildTypographyCss(view.fontPreset, view.palette),
  ]
    .filter(Boolean)
    .join('\n\n');
  const built: Record<DshStyleName, string> = {
    palette: paletteCss,
    corners: view.squircleCorners.enabled
      ? buildCornerCss({
          scale: view.squircleCorners.scale,
          shape: view.squircleCorners.shape,
        })
      : '',
    background: buildBackgroundCss(view),
    code: buildCodeCss(view),
    custom: view.customCss.join('\n'),
  };
  if (dshCssCache.size >= 64) dshCssCache.clear();
  dshCssCache.set(key, built);
  return { ...built };
}

export { buildBackgroundCss } from './background';
export { SQUIRCLE_K, buildCornerCss } from './corners';
export { buildPaletteCss, buildPaletteVariables, buildShikiVariables } from './palette';
export { buildCodeCss } from './effects';
export { buildPerformanceCss } from './performance';
export { buildTypographyCss } from './typography';
