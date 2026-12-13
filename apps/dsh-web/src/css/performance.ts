import { PerformanceMode } from '@woodfish/theme-core';
import { selectorOf } from '../selectors';

/** Scroll and compositor optimizations for Performance mode in dsh. */
export function buildPerformanceCss(mode: PerformanceMode): string {
  if (mode !== 'performance') return '';
  const root = ':root[data-woodfish-perf="performance"]';
  const composer = selectorOf('composer');
  return [
    `${root} [data-conversation-scroll] {`,
    '  contain: layout style;',
    '}',
    `${root} ${composer} {`,
    '  box-shadow: none !important;',
    '  transition: none !important;',
    '}',
  ].join('\n');
}
