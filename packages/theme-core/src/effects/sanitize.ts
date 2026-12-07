import { isValidCssColor } from '../color/validate';

export interface NumericRange {
  readonly minimum: number;
  readonly maximum: number;
}

export const EFFECT_INPUT_LIMITS = {
  customRuleCount: 32,
  customRuleLength: 4096,
  customRulesTotalLength: 16384,
  gradientStopCount: 16,
  gradientStopLength: 64,
} as const;

export function sanitizeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function sanitizeNumber(value: unknown, fallback: number, range: NumericRange): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(range.minimum, Math.min(range.maximum, value))
    : fallback;
}

export function sanitizeEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

const UNSAFE_CSS_PATTERN =
  /<\/?script\b|<\/style\b|<!--|-->|WOODFISH_THEME_(?:START|END)|@import\b|url\s*\(|(?:-webkit-)?image-set\s*\(|\bimage\s*\(|(?:https?|data|file|ftp|blob):/i;

export function containsUnsafeCss(value: string): boolean {
  if (UNSAFE_CSS_PATTERN.test(value)) return true;
  // Follow CSS Syntax Level 3 §3.3 input preprocessing (\r\n, \r, \f -> \n) before comment
  // stripping and §4.3.7 escape decoding so \75\r\nrl(...) and @\69\r\nmport cannot bypass checks.
  const normalized = value
    .replace(/\r\n|\r|\f/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\\n/g, '')
    .replace(
      /\\([0-9a-f]{1,6})[ \t\n]?|\\([^\n])/gi,
      (_m, hex: string | undefined, esc: string | undefined) => {
        if (!hex) return esc ?? '';
        const cp = Number.parseInt(hex, 16);
        return cp === 0 || cp > 0x10ffff ? '\uFFFD' : String.fromCodePoint(cp);
      }
    );
  return UNSAFE_CSS_PATTERN.test(normalized);
}

export function sanitizeCustomCssRules(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const rules: string[] = [];
  let total = 0;
  for (const candidate of value.slice(0, EFFECT_INPUT_LIMITS.customRuleCount)) {
    if (typeof candidate !== 'string') continue;
    const rule = candidate.trim();
    if (
      !rule.length ||
      rule.length > EFFECT_INPUT_LIMITS.customRuleLength ||
      total + rule.length > EFFECT_INPUT_LIMITS.customRulesTotalLength ||
      containsUnsafeCss(rule)
    ) {
      continue;
    }
    rules.push(rule);
    total += rule.length;
  }
  return rules;
}

export function sanitizeGradientStops(value: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const stops = value
    .slice(0, EFFECT_INPUT_LIMITS.gradientStopCount)
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.trim())
    .filter(
      (c) =>
        c.length > 0 &&
        c.length <= EFFECT_INPUT_LIMITS.gradientStopLength &&
        !containsUnsafeCss(c) &&
        isValidCssColor(c)
    );
  return stops.length >= 2 ? stops : [...fallback];
}
