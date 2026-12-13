import { PerformanceMode } from '@woodfish/theme-core';
import { CODEX_SELECTORS, selectorOf } from '../selectors';

/**
 * Scroll and compositor optimizations for Performance mode in Codex.
 * Keeps palettes, typography, and squircle corners intact while stripping heavy shadows,
 * transitions, and continuous decorative paint work on Win10 and integrated GPUs.
 */
export function buildPerformanceCss(mode: PerformanceMode): string {
  if (mode !== 'performance') return '';
  const root = ':root[data-woodfish-perf="performance"]';
  const composerSurface = CODEX_SELECTORS.composerSurface.selectors.join(', ');
  const timeline = selectorOf('timeline');
  const primaryBtn = selectorOf('composerPrimaryButton');
  return [
    `${root} ${timeline} {`,
    '  contain: layout style;',
    '}',
    `${root} :is(${composerSurface}) {`,
    '  box-shadow: 0 0 0 1px color-mix(in oklab, var(--app-color-border, currentColor) 55%, transparent) !important;',
    '  transition: none !important;',
    '}',
    `${root} ${primaryBtn} {`,
    '  box-shadow: none !important;',
    '}',
  ].join('\n');
}
