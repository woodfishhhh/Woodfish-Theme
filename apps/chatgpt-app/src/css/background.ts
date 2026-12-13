import {
  buildBackgroundCopyDeclarations,
  buildBackgroundFillImage,
  buildBackgroundLayerCss,
} from '@woodfish/renderer-runtime';
import {
  CODEX_BACKGROUND_VIDEO_FRAME,
  CODEX_BACKGROUND_VIDEO_NODE_ID,
  CODEX_BACKGROUND_VIDEO_READY,
  CODEX_BACKGROUND_VIDEO_STILL,
} from '../backgroundVideo';
import { CODEX_SELECTORS, selectorOf } from '../selectors';
import { CODEX_GRADIENT_BACKGROUND_ID, CodexCoreView } from '../settings';

/** Codex's surface color, read at the root before Woodfish clears it inside the thread. */
const SURFACE = '--woodfish-codex-surface';

function rule(selector: string, declarations: string[]): string {
  return [`${selector} {`, ...declarations, '}'].join('\n');
}

/**
 * The window background in Codex. The layer sits under the whole window; the thread, the
 * window frame and pages like Settings are cleared so it shows through. The sidebar and
 * the composer are frosted panels and Codex's own fades and the strip behind the composer
 * (content scrolls under them) become copies of the layer. Every one of them is a static
 * image pinned to the window, no backdrop-filter: measured in a streaming reply, live
 * filters on these areas roughly doubled the frame time (the running indicator, the caret
 * and the text scrolling under the composer force a recompute every frame).
 */
export function buildBackgroundCss(settings: CodexCoreView): string {
  const background = settings.background;
  if (!background.enabled) {
    return '';
  }
  const surface = `var(${SURFACE})`;
  const fill =
    background.image === CODEX_GRADIENT_BACKGROUND_ID
      ? buildBackgroundFillImage(background.fill)
      : undefined;
  const topFade = selectorOf('mainTopFade');
  const footerFade = `${selectorOf('timeline')} .from-surface.pointer-events-none`;
  const footer = selectorOf('threadFooter');
  const footerBackdrop = selectorOf('threadFooterBackdrop');
  const composer = CODEX_SELECTORS.composerLayout.selectors.join(',\n');
  const composerFill = CODEX_SELECTORS.composerFill.selectors.join(',\n');
  const composerSurface =
    'var(--color-background-composer-surface, var(--color-surface-elevated-secondary))';
  const video = `#${CODEX_BACKGROUND_VIDEO_NODE_ID}`;
  const heldVideo = `${video}[${CODEX_BACKGROUND_VIDEO_STILL}]`;
  const still = `${heldVideo} + canvas[${CODEX_BACKGROUND_VIDEO_FRAME}]`;
  const playingBody = `body:has(> ${video}[${CODEX_BACKGROUND_VIDEO_READY}]:not([${CODEX_BACKGROUND_VIDEO_STILL}]))`;
  const stillBody = `body:has(> ${still})`;
  const scene = '#woodfish-codex-workshop-scene';
  const sceneStill = '#woodfish-codex-workshop-scene-still';
  const sceneReady = `${scene}[data-woodfish-scene-ready]`;
  const sceneBody = `body:has(> ${sceneReady})`;
  const sceneStillBody = `body:has(> ${sceneStill})`;
  const dynamicBody = `:is(${playingBody}, ${stillBody}, ${sceneBody}, ${sceneStillBody})`;

  const css = [
    rule(':root', [`  ${SURFACE}: var(--color-surface);`]),
    buildBackgroundLayerCss(background, {
      layerSelector: 'body::before',
      base: surface,
      lightScope: '[data-theme="light"]',
      image: fill,
    }),
    rule(`${video},\n${still}`, [
      '  display: block !important;',
      '  position: fixed;',
      '  inset: 0;',
      '  width: 100%;',
      '  height: 100%;',
      '  z-index: -2;',
      '  pointer-events: none;',
      `  object-fit: ${background.size};`,
      `  object-position: ${background.position};`,
      `  background-color: ${surface};`,
    ]),
    rule(heldVideo, ['  visibility: hidden;']),
    rule(`${scene},\n${sceneStill}`, [
      '  position: fixed;',
      '  inset: 0;',
      '  pointer-events: none;',
      '  overflow: hidden;',
    ]),
    rule(scene, ['  z-index: -3;']),
    rule(`${scene}:not([data-woodfish-scene-rendered])`, ['  visibility: hidden;']),
    rule(sceneStill, [
      '  z-index: -2;',
      '  width: 100%;',
      '  height: 100%;',
      `  object-fit: ${background.size};`,
      '  object-position: center;',
      `  background-color: ${surface};`,
    ]),
    // Leave the background opacity veil in place above the live scene and its still frame.
    rule(
      `${playingBody}::before,\n${stillBody}::before,\n${sceneBody}::before,\n${sceneStillBody}::before`,
      ['  background-color: transparent;']
    ),
    // These host surfaces paint above the negative-z picture, including body itself.
    rule(
      [
        'body',
        'main.bg-surface',
        selectorOf('appShell'),
        selectorOf('page'),
        selectorOf('backgroundSurface'),
      ].join(',\n'),
      ['  background-color: transparent !important;']
    ),
    rule(selectorOf('timeline'), ['  contain: layout style;']),
    rule(
      selectorOf('sidebar'),
      buildBackgroundCopyDeclarations(background, {
        base: surface,
        image: fill,
        soft: true,
        tint: surface,
      })
    ),
    // Paint top/bottom scroll fades and footer with lightweight translucent theme veils
    // instead of `background-attachment: fixed` copies + `mask-image`, so the chat timeline
    // stays on Chromium's GPU compositor scroll path (especially on Win10 / integrated GPUs).
    rule(topFade, [
      `  background: linear-gradient(to bottom, color-mix(in oklab, ${surface} 92%, transparent), transparent) !important;`,
    ]),
    rule(footerFade, [
      `  background: linear-gradient(to top, color-mix(in oklab, ${surface} 92%, transparent), transparent) !important;`,
    ]),
    rule(footer, [`  background: color-mix(in oklab, ${surface} 90%, transparent) !important;`]),
    rule(`${dynamicBody} :is(${topFade}, ${footerFade})`, [
      `  background: color-mix(in oklab, ${surface} 90%, transparent) !important;`,
    ]),
    rule(`${dynamicBody} :is(${footer})`, ['  background: transparent !important;']),
    // Codex 26.1120+ paints a gradient (::before) and solid strip (::after) on the wrapper
    // around [data-thread-scroll-footer]; clear both so the window background shows through
    // beside and below the composer without altering the composer surface itself.
    rule(`${footerBackdrop}::before,\n${footerBackdrop}::after`, [
      '  background: transparent !important;',
    ]),
    rule(composer, [
      '  --composer-layout-surface-background: transparent !important;',
      '  --composer-layout-surface-backdrop-filter: none !important;',
    ]),
    // The copy goes on the element Codex rounds, so it follows Codex's own radius.
    rule(
      composerFill,
      buildBackgroundCopyDeclarations(background, {
        base: surface,
        image: fill,
        soft: true,
        tint: composerSurface,
      })
    ),
  ].join('\n\n');
  return `@media not (prefers-reduced-transparency: reduce) {\n${css}\n}`;
}
