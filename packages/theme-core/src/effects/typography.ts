import { sanitizeEnum } from './sanitize';

export const FONT_PRESET_IDS = ['auto', 'gemini', 'system'] as const;
export type FontPresetId = (typeof FONT_PRESET_IDS)[number];

export interface TypographyStack {
  readonly ui: string;
  readonly mono: string;
}

export interface FontPresetSpec {
  readonly id: FontPresetId;
  readonly label: string;
  readonly labelEn: string;
  readonly description: string;
  readonly descriptionEn: string;
}

/**
 * Local-only progressive font stack inspired by Gemini's clean geometric sans & code typography.
 * Never loads remote webfonts so offline/CSP-restricted hosts render immediately without stalls.
 */
export const GEMINI_TYPOGRAPHY: Readonly<TypographyStack> = /* @__PURE__ */ Object.freeze({
  ui: '"Google Sans", "Google Sans Text", "Inter", "HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif',
  mono: '"JetBrains Mono", "Google Sans Mono", "Cascadia Code", "SF Mono", "Consolas", "HarmonyOS Sans SC", "Microsoft YaHei UI", ui-monospace, monospace',
});

export const FONT_PRESETS: readonly FontPresetSpec[] = /* @__PURE__ */ Object.freeze([
  Object.freeze({
    id: 'auto' as const,
    label: '跟随主题',
    labelEn: 'Follow theme',
    description: '使用 Gemini 主题时自动启用现代无衬线与等宽代码字体栈，其他主题保持宿主原生字体',
    descriptionEn:
      'Automatically apply the Gemini sans & mono stack on Gemini themes; keep host defaults elsewhere',
  }),
  Object.freeze({
    id: 'gemini' as const,
    label: 'Gemini 字体',
    labelEn: 'Gemini sans',
    description:
      '始终使用 Google Sans / Inter / HarmonyOS Sans / PingFang SC / Microsoft YaHei UI 本地渐进字体栈',
    descriptionEn:
      'Always apply the local progressive Google Sans / Inter / HarmonyOS Sans / PingFang SC / Microsoft YaHei UI stack',
  }),
  Object.freeze({
    id: 'system' as const,
    label: '宿主默认',
    labelEn: 'Host default',
    description: '始终保持宿主原生字体，不覆盖界面与代码字体',
    descriptionEn: 'Always keep the host application default UI and code fonts',
  }),
]);

export const DEFAULT_FONT_PRESET: FontPresetId = 'auto';

export function normalizeFontPreset(value: unknown): FontPresetId {
  return sanitizeEnum(value, FONT_PRESET_IDS, DEFAULT_FONT_PRESET);
}

export function isGeminiPaletteSlug(slug: string | null | undefined): boolean {
  return slug === 'gemini-dark' || slug === 'gemini-light';
}

/** Resolves the effective local typography stack for a font preset and active palette slug. */
export function resolveTypography(
  preset: FontPresetId,
  paletteSlug: string | null | undefined
): TypographyStack | null {
  if (preset === 'gemini') return GEMINI_TYPOGRAPHY;
  if (preset === 'system') return null;
  return isGeminiPaletteSlug(paletteSlug) ? GEMINI_TYPOGRAPHY : null;
}
