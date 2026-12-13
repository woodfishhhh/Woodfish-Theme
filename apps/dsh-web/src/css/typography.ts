import { FontPresetId, TypographyStack, resolveTypography } from '@woodfish/theme-core';
import { modeScope } from '../selectors';
import { DshSettings } from '../settings';

function typographyRules(scope: string, stack: TypographyStack): string {
  return [
    `${scope} {`,
    `  --ds-font-family: ${stack.ui} !important;`,
    `  --ds-font-family-sans: ${stack.ui} !important;`,
    `  --ds-font-family-code: ${stack.mono} !important;`,
    `  font-family: ${stack.ui} !important;`,
    '}',
    `${scope} :is(code, pre, kbd, samp, [data-code-block-content]) {`,
    `  font-family: ${stack.mono} !important;`,
    '}',
  ].join('\n');
}

/** Builds local-only progressive font overrides for dsh. */
export function buildTypographyCss(
  fontPreset: FontPresetId,
  palette: DshSettings['palette']
): string {
  if (fontPreset === 'system') return '';
  if (fontPreset === 'gemini') {
    const stack = resolveTypography('gemini', null);
    return stack ? typographyRules(':root:root body', stack) : '';
  }
  const parts: string[] = [];
  for (const mode of ['dark', 'light'] as const) {
    const stack = resolveTypography('auto', palette[mode]);
    if (!stack) continue;
    parts.push(typographyRules(modeScope(mode), stack));
  }
  return parts.join('\n\n');
}
