import { FontPresetId, TypographyStack, resolveTypography } from '@woodfish/theme-core';
import { CODE_ROOT_SELECTOR } from '../selectors';
import { CodexSettings } from '../settings';

function typographyRules(scope: string, bodyScope: string, stack: TypographyStack): string {
  const codeScope = `${bodyScope ? `${bodyScope} ` : ''}:is(code, pre, kbd, samp, ${CODE_ROOT_SELECTOR})`;
  return [
    `${scope} {`,
    `  --font-ui-family: ${stack.ui} !important;`,
    `  --font-sans: ${stack.ui} !important;`,
    `  --font-code-family: ${stack.mono} !important;`,
    `  --font-mono: ${stack.mono} !important;`,
    '}',
    `${bodyScope || 'body'} {`,
    `  font-family: ${stack.ui} !important;`,
    '}',
    `${codeScope} {`,
    `  font-family: ${stack.mono} !important;`,
    '}',
  ].join('\n');
}

/**
 * Builds local-only progressive font overrides for Codex.
 * Codex writes `--font-ui-family` / `--font-code-family` inline on `<html>` / `<body>`, so
 * `!important` is required to take precedence without touching inline styles.
 */
export function buildTypographyCss(
  fontPreset: FontPresetId,
  palette: CodexSettings['palette']
): string {
  if (fontPreset === 'system') return '';
  if (fontPreset === 'gemini') {
    const stack = resolveTypography('gemini', null);
    return stack ? typographyRules(':root, body', 'body', stack) : '';
  }
  const parts: string[] = [];
  for (const mode of ['dark', 'light'] as const) {
    const stack = resolveTypography('auto', palette[mode]);
    if (!stack) continue;
    const themeScope = `[data-theme="${mode}"]`;
    parts.push(typographyRules(`${themeScope}, ${themeScope} body`, `${themeScope} body`, stack));
  }
  return parts.join('\n\n');
}
