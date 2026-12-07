import {
  DEFAULT_ANCHOR_HUE,
  DEFAULT_CURSOR_GRADIENT_STOPS,
  GradientPreset,
  OklchColor,
  PaletteTone,
  PaletteTokenRole,
  TokenGradientColors,
  WOODFISH_PALETTES,
  WoodfishPalette,
  clamp,
  containsUnsafeCss,
  contrastRatio,
  deriveTokenGradient,
  findGradientPreset,
  gamutMapOklch,
  isValidCssColor,
  normalizeHue,
  paletteContrast,
  parseCssColor,
  pickAccentHue,
  rankPaletteAnchorHue,
  rgbToOklch,
} from '@woodfish/theme-core';
import {
  CustomThemeDraft,
  DEFAULT_CUSTOM_DRAFT,
  LabState,
  normalizeCustomDraft,
  normalizeHexColor,
  sanitizeDraftName,
} from '../state/labState';

export const MAX_THEME_JSON_LENGTH = 512_000;
const MAX_TOKEN_RULES = 2000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ParsedVscodeThemeResult {
  ok: boolean;
  draft: CustomThemeDraft;
  extractedCount: number;
  errorCode?: 'empty' | 'too-large' | 'invalid-json' | 'not-object' | 'no-colors';
}

export interface TokenGradientMetric {
  role: PaletteTokenRole;
  label: string;
  baseHex: string;
  oklch: OklchColor;
  contrast: number;
  wcag: 'AAA' | 'AA' | 'AA-Large' | 'Low';
  gradient: TokenGradientColors;
}

export interface ActiveThemeSummary {
  palette: WoodfishPalette;
  preset: GradientPreset | null;
  anchorHue: number;
  isCustom: boolean;
  isHandTuned: boolean;
  fgContrast: number;
  tokenMetrics: TokenGradientMetric[];
}

function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number): string =>
    Math.round(clamp(v, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

function oklchToHex(l: number, c: number, h: number): string {
  const rgb = gamutMapOklch({ l: clamp(l, 0, 1), c: Math.max(0, c), h: normalizeHue(h) });
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

function shiftHexLightness(hex: string, deltaL: number, chromaScale = 1): string {
  const parsed = parseCssColor(hex);
  if (!parsed) return hex;
  const o = rgbToOklch(parsed);
  return oklchToHex(clamp(o.l + deltaL, 0.02, 0.98), o.c * chromaScale, o.h);
}

function blendHex(left: string, right: string, ratio: number): string {
  const a = parseCssColor(left);
  const b = parseCssColor(right);
  if (!a || !b) return left;
  const t = clamp(ratio, 0, 1);
  return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}

/**
 * Strips `//` line comments, `/* *\/` block comments and trailing commas from JSONC text
 * using a single-pass state machine (safe against ReDoS and preserves comment-like text in strings).
 */
export function stripJsonc(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    const next = i + 1 < len ? input[i + 1] : '';

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && input[i] !== '\n' && input[i] !== '\r') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < len && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i = Math.min(len, i + 2);
      out += ' ';
      continue;
    }

    out += ch;
    i += 1;
  }

  // Strip trailing commas before `}` or `]` outside strings in a second linear pass.
  let cleaned = '';
  inString = false;
  escaped = false;
  for (let j = 0; j < out.length; j += 1) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ',') {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k += 1;
      if (k < out.length && (out[k] === '}' || out[k] === ']')) {
        continue;
      }
    }
    cleaned += ch;
  }
  return cleaned;
}

function safeJsonParse(raw: string): unknown {
  return JSON.parse(raw, (key, value: unknown) => {
    if (FORBIDDEN_KEYS.has(key)) return undefined;
    return value;
  });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 32 || containsUnsafeCss(trimmed) || !isValidCssColor(trimmed)) {
    return null;
  }
  const parsed = parseCssColor(trimmed);
  if (!parsed) return null;
  return rgbToHex(parsed.r, parsed.g, parsed.b);
}

function extractScopes(scopeField: unknown): string[] {
  if (typeof scopeField === 'string') {
    return scopeField
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }
  if (Array.isArray(scopeField)) {
    return scopeField
      .filter((item): item is string => typeof item === 'string')
      .flatMap((s) => s.split(','))
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }
  return [];
}

function matchScopeRole(
  scopes: readonly string[]
): keyof Omit<CustomThemeDraft, 'name' | 'bg' | 'fg' | 'accent'> | null {
  for (const scope of scopes) {
    if (scope === 'comment' || scope.startsWith('comment.')) return 'comment';
    if (scope === 'string' || scope.startsWith('string.')) return 'string';
    if (
      scope === 'entity.name.function' ||
      scope.startsWith('entity.name.function.') ||
      scope === 'support.function'
    ) {
      return 'func';
    }
    if (
      scope === 'entity.name.type' ||
      scope.startsWith('entity.name.type.') ||
      scope === 'entity.name.class' ||
      scope === 'support.type'
    ) {
      return 'type';
    }
    if (
      scope === 'keyword' ||
      scope.startsWith('keyword.control') ||
      scope === 'storage.type' ||
      scope === 'storage.modifier'
    ) {
      return 'keyword';
    }
  }
  return null;
}

/**
 * Parses an untrusted VS Code theme JSON / JSONC snippet into a strictly validated `CustomThemeDraft`.
 * Guaranteed never to throw, pollute prototypes, or emit unsafe CSS / XSS strings.
 */
export function parseVscodeThemeJson(
  rawInput: string,
  fallback: CustomThemeDraft = DEFAULT_CUSTOM_DRAFT
): ParsedVscodeThemeResult {
  const safeFallback = normalizeCustomDraft(fallback);
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return { ok: false, draft: safeFallback, extractedCount: 0, errorCode: 'empty' };
  }
  if (rawInput.length > MAX_THEME_JSON_LENGTH) {
    return { ok: false, draft: safeFallback, extractedCount: 0, errorCode: 'too-large' };
  }

  let parsed: unknown;
  try {
    parsed = safeJsonParse(stripJsonc(rawInput));
  } catch {
    return { ok: false, draft: safeFallback, extractedCount: 0, errorCode: 'invalid-json' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, draft: safeFallback, extractedCount: 0, errorCode: 'not-object' };
  }

  const next: CustomThemeDraft = { ...safeFallback };
  let colorCount = 0;

  if (typeof parsed.name === 'string') {
    const cleanName = sanitizeDraftName(parsed.name, '');
    if (cleanName) {
      next.name = cleanName;
    }
  }

  if (isPlainRecord(parsed.colors)) {
    const colors = parsed.colors;
    const bg = safeHex(colors['editor.background']) ?? safeHex(colors['workbench.background']);
    const fg = safeHex(colors['editor.foreground']) ?? safeHex(colors['foreground']);
    const accent =
      safeHex(colors['activityBarBadge.background']) ??
      safeHex(colors['button.background']) ??
      safeHex(colors['focusBorder']) ??
      safeHex(colors['textLink.foreground']);
    if (bg) {
      next.bg = bg;
      colorCount += 1;
    }
    if (fg) {
      next.fg = fg;
      colorCount += 1;
    }
    if (accent) {
      next.accent = accent;
      colorCount += 1;
    }
  }

  if (Array.isArray(parsed.tokenColors)) {
    const tokenColors: readonly unknown[] = parsed.tokenColors;
    const foundRoles = new Set<string>();
    const limit = Math.min(tokenColors.length, MAX_TOKEN_RULES);
    for (let i = 0; i < limit; i += 1) {
      const rule = tokenColors[i];
      if (!isPlainRecord(rule) || !isPlainRecord(rule.settings)) continue;
      const color = safeHex(rule.settings.foreground);
      if (!color) continue;
      const role = matchScopeRole(extractScopes(rule.scope));
      if (role && !foundRoles.has(role)) {
        next[role] = color;
        foundRoles.add(role);
        colorCount += 1;
      }
    }
  }

  if (colorCount === 0) {
    return {
      ok: false,
      draft: safeFallback,
      extractedCount: 0,
      errorCode: 'no-colors',
    };
  }

  return {
    ok: true,
    draft: normalizeCustomDraft(next),
    extractedCount: colorCount,
  };
}

/**
 * Synthesizes a full `WoodfishPalette` from a `CustomThemeDraft`, deriving consistent UI surfaces,
 * ANSI 16 colors, and effect metadata via `@woodfish/theme-core` OKLCH math.
 */
export function buildCustomPalette(draftInput: CustomThemeDraft): WoodfishPalette {
  const draft = normalizeCustomDraft(draftInput);
  const bgParsed = parseCssColor(draft.bg) ?? { r: 31, g: 31, b: 31, alpha: 1 };
  const bgOklch = rgbToOklch(bgParsed);
  const tone: PaletteTone = bgOklch.l >= 0.52 ? 'light' : 'dark';
  const step = tone === 'light' ? -0.04 : 0.04;

  const accentParsed = parseCssColor(draft.accent) ?? { r: 0, g: 120, b: 212, alpha: 1 };
  const accentOklch = rgbToOklch(accentParsed);
  const accent2 = oklchToHex(
    clamp(accentOklch.l + (tone === 'light' ? -0.04 : 0.06), 0.25, 0.85),
    Math.max(0.11, accentOklch.c),
    accentOklch.h + 52
  );
  const darkOnAccent = contrastRatio(accentParsed, { r: 16, g: 20, b: 30 });
  const lightOnAccent = contrastRatio(accentParsed, { r: 255, g: 255, b: 255 });
  const accentFg = darkOnAccent >= lightOnAccent ? '#10141E' : '#FFFFFF';

  const bgAlt = shiftHexLightness(draft.bg, step * 0.7);
  const bgDeep = shiftHexLightness(draft.bg, -step * 0.9);
  const bgWidget = shiftHexLightness(draft.bg, step * 1.4);
  const border = blendHex(draft.bg, draft.fg, 0.16);
  const fgMuted = blendHex(draft.fg, draft.bg, 0.28);
  const fgSubtle = blendHex(draft.fg, draft.bg, 0.48);

  const error = tone === 'light' ? '#C93B4B' : '#FF6B7E';
  const warning = tone === 'light' ? '#B57614' : '#EACD61';
  const info = draft.accent;
  const success = tone === 'light' ? '#2A8F58' : '#3CEC85';

  const number = oklchToHex(
    clamp(tone === 'light' ? 0.5 : 0.76, 0.2, 0.9),
    0.15,
    accentOklch.h + 135
  );
  const parameter = oklchToHex(
    clamp(tone === 'light' ? 0.52 : 0.78, 0.2, 0.9),
    0.14,
    accentOklch.h + 30
  );
  const property = blendHex(draft.fg, draft.type, 0.45);
  const decorator = oklchToHex(
    clamp(tone === 'light' ? 0.48 : 0.74, 0.2, 0.9),
    0.17,
    accentOklch.h - 45
  );

  const ansi =
    tone === 'light'
      ? [
          draft.fg,
          error,
          success,
          warning,
          draft.accent,
          draft.keyword,
          draft.type,
          fgMuted,
          fgSubtle,
          shiftHexLightness(error, -0.06),
          shiftHexLightness(success, -0.06),
          shiftHexLightness(warning, -0.06),
          shiftHexLightness(draft.accent, -0.06),
          shiftHexLightness(draft.keyword, -0.06),
          shiftHexLightness(draft.type, -0.06),
          draft.bg,
        ]
      : [
          bgDeep,
          error,
          success,
          warning,
          draft.accent,
          draft.keyword,
          draft.type,
          draft.fg,
          fgSubtle,
          shiftHexLightness(error, 0.08),
          shiftHexLightness(success, 0.08),
          shiftHexLightness(warning, 0.08),
          shiftHexLightness(draft.accent, 0.08),
          shiftHexLightness(draft.keyword, 0.08),
          shiftHexLightness(draft.type, 0.08),
          '#FFFFFF',
        ];

  return {
    slug: 'custom',
    label: draft.name,
    type: tone,
    ui: {
      bg: draft.bg,
      bgAlt,
      bgDeep,
      bgWidget,
      border,
      fg: draft.fg,
      fgMuted,
      fgSubtle,
      lineHighlight: blendHex(draft.bg, draft.fg, 0.06),
      selection: blendHex(draft.bg, draft.accent, 0.28),
      selectionInactive: blendHex(draft.bg, draft.accent, 0.16),
      findMatch: blendHex(draft.bg, warning, 0.34),
      accent: draft.accent,
      accentFg,
      accent2,
      error,
      warning,
      info,
      success,
    },
    tokens: {
      keyword: draft.keyword,
      storage: draft.keyword,
      function: draft.func,
      type: draft.type,
      string: draft.string,
      number,
      parameter,
      variable: draft.fg,
      property,
      decorator,
      operator: draft.accent,
      punctuation: fgMuted,
      comment: draft.comment,
      tag: draft.keyword,
      attribute: draft.func,
      regexp: draft.type,
      escape: warning,
      namespace: draft.type,
      macro: decorator,
      self: error,
      invalid: error,
    },
    ansi,
    meta: {
      activityBadgeGradient: `linear-gradient(135deg, ${draft.accent}, ${accent2})`,
      activityBadgeTextColor: accentFg,
      tabBorderGradient: `linear-gradient(90deg, ${draft.accent}, ${accent2}, ${draft.type}, ${draft.accent})`,
      runtime: {
        cursorDefaults: {
          animationDuration: 8,
          gradientStops: [draft.accent, accent2, draft.type, draft.string, draft.accent],
          borderRadius: 2,
          glowBlur: 0,
          glowOpacity: 0.7,
        },
      },
    },
  };
}

export function resolveActivePalette(state: LabState): WoodfishPalette {
  if (state.theme === 'custom') {
    return buildCustomPalette(state.custom);
  }
  const found = WOODFISH_PALETTES.find((palette) => palette.slug === state.theme);
  return found ?? WOODFISH_PALETTES[0];
}

export function resolveCursorStops(palette: WoodfishPalette, followTheme: boolean): string[] {
  if (!followTheme) return [...DEFAULT_CURSOR_GRADIENT_STOPS];
  const stops = palette.meta.runtime?.cursorDefaults?.gradientStops;
  if (stops && stops.length >= 2) return [...stops];
  return [
    palette.ui.accent,
    palette.ui.accent2,
    palette.tokens.function,
    palette.tokens.string,
    palette.ui.accent,
  ];
}

function wcagRating(ratio: number): 'AAA' | 'AA' | 'AA-Large' | 'Low' {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA-Large';
  return 'Low';
}

const INSPECTED_ROLES: ReadonlyArray<readonly [PaletteTokenRole, string]> = [
  ['keyword', 'Keyword'],
  ['function', 'Function'],
  ['type', 'Type'],
  ['string', 'String'],
  ['number', 'Number'],
  ['parameter', 'Parameter'],
  ['property', 'Property'],
  ['comment', 'Comment'],
];

/**
 * Evaluates the active theme through `@woodfish/theme-core`'s real OKLCH gradient derivation,
 * preset lookup, anchor hue ranking, and WCAG contrast engine.
 */
export function computeThemeSummary(state: LabState): ActiveThemeSummary {
  const palette = resolveActivePalette(state);
  const isCustom = state.theme === 'custom';
  const preset = isCustom ? null : findGradientPreset(palette.slug);
  const tokenColors = Object.values(palette.tokens);
  const rawAnchorHue =
    rankPaletteAnchorHue(tokenColors) ??
    pickAccentHue([palette.ui.accent, palette.ui.accent2]) ??
    DEFAULT_ANCHOR_HUE;
  const anchorHue = normalizeHue(rawAnchorHue);

  const fgContrast = Number(paletteContrast(palette.ui.fg, palette.ui.bg).toFixed(2));

  const tokenMetrics: TokenGradientMetric[] = INSPECTED_ROLES.map(([role, label]) => {
    const baseHex = normalizeHexColor(palette.tokens[role], palette.ui.fg);
    const parsed = parseCssColor(baseHex) ?? { r: 208, g: 215, b: 228, alpha: 1 };
    const oklch = rgbToOklch(parsed);
    const contrast = Number(paletteContrast(baseHex, palette.ui.bg).toFixed(2));
    const derived = deriveTokenGradient(baseHex, {
      anchorHue,
      hueShift: state.hueShift,
      lightnessDelta: state.lightnessDelta,
      neutralChroma: state.neutralChroma,
      punctuation: false,
      background: palette.ui.bg,
      foreground: palette.ui.fg,
      preset,
    }) ?? {
      stops: [baseHex, baseHex],
      angle: state.angle,
      base: baseHex,
      glowNear: baseHex,
      glowMid: baseHex,
      glowFar: baseHex,
      punctuationNear: baseHex,
      punctuationFar: baseHex,
      neutral: false,
      preset: false,
    };
    return {
      role,
      label,
      baseHex,
      oklch: { l: oklch.l, c: oklch.c, h: normalizeHue(oklch.h) },
      contrast,
      wcag: wcagRating(contrast),
      gradient: derived,
    };
  });

  return {
    palette,
    preset,
    anchorHue,
    isCustom,
    isHandTuned: preset !== null,
    fgContrast,
    tokenMetrics,
  };
}

export const SAMPLE_VSCODE_JSON_DARK_MODERN = `{
  // VS Code Dark Modern excerpt (JSONC supported)
  "name": "Dark Modern",
  "type": "dark",
  "colors": {
    "editor.background": "#1F1F1F",
    "editor.foreground": "#CCCCCC",
    "activityBarBadge.background": "#0078D4"
  },
  "tokenColors": [
    { "scope": "keyword.control", "settings": { "foreground": "#C586C0" } },
    { "scope": "entity.name.function", "settings": { "foreground": "#DCDCAA" } },
    { "scope": "entity.name.type", "settings": { "foreground": "#4EC9B0" } },
    { "scope": "string", "settings": { "foreground": "#CE9178" } },
    { "scope": "comment", "settings": { "foreground": "#6A9955" } },
  ]
}`;

export const SAMPLE_VSCODE_JSON_SOLARIZED = `{
  /* Solarized Light excerpt */
  "name": "Solarized Light",
  "type": "light",
  "colors": {
    "editor.background": "#FDF6E3",
    "editor.foreground": "#657B83",
    "activityBarBadge.background": "#268BD2"
  },
  "tokenColors": [
    { "scope": "keyword", "settings": { "foreground": "#859900" } },
    { "scope": "entity.name.function", "settings": { "foreground": "#268BD2" } },
    { "scope": "entity.name.type", "settings": { "foreground": "#B58900" } },
    { "scope": "string", "settings": { "foreground": "#2AA198" } },
    { "scope": "comment", "settings": { "foreground": "#93A1A1" } }
  ]
}`;
