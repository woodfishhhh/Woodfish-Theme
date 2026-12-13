import {
  BACKGROUND_RANGES,
  DEFAULT_BACKGROUND,
  DEFAULT_GLOW,
  DEFAULT_TEXT_GRADIENT,
  GLOW_RANGES,
  TEXT_GRADIENT_RANGES,
  WOODFISH_PALETTES,
  clamp,
  isValidCssColor,
  parseCssColor,
  sanitizeBoolean,
  sanitizeEnum,
  sanitizeNumber,
} from '@woodfish/theme-core';
import {
  SQUIRCLE_K,
  SQUIRCLE_MAX_SCALE,
  SQUIRCLE_MIN_SCALE,
  SQUIRCLE_SHAPES,
  SquircleShape,
  normalizeSquircleScale,
  normalizeSquircleShape,
} from '@woodfish/renderer-runtime';

export const HOST_IDS = ['vscode', 'codex', 'neovim', 'terminal'] as const;
export type HostId = (typeof HOST_IDS)[number];

export const COMPARE_MODES = ['after', 'split', 'before'] as const;
export type CompareMode = (typeof COMPARE_MODES)[number];

export const LANGS = ['zh', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export const TRAIL_STYLES = ['block', 'line'] as const;
export type TrailStyle = (typeof TRAIL_STYLES)[number];

export const REVEAL_STYLES = ['fade', 'blur', 'glow'] as const;
export type RevealStyle = (typeof REVEAL_STYLES)[number];

export const WORKBENCH_TABS = ['effects', 'oklch', 'custom'] as const;
export type WorkbenchTab = (typeof WORKBENCH_TABS)[number];

export const INSTALL_HOSTS = [
  'vscode',
  'cursor',
  'jetbrains',
  'neovim',
  'codex',
  'dsh',
  'terminal',
] as const;
export type InstallHostId = (typeof INSTALL_HOSTS)[number];

export interface CustomThemeDraft {
  name: string;
  bg: string;
  fg: string;
  accent: string;
  keyword: string;
  func: string;
  string: string;
  type: string;
  comment: string;
}

export const DEFAULT_CUSTOM_DRAFT: Readonly<CustomThemeDraft> = Object.freeze({
  name: 'Custom Theme',
  bg: '#1F1F1F',
  fg: '#CCCCCC',
  accent: '#0078D4',
  keyword: '#569CD6',
  func: '#DCDCAA',
  string: '#CE9178',
  type: '#4EC9B0',
  comment: '#6A9955',
});

export interface LabState {
  theme: string;
  host: HostId;
  lang: Lang;
  compare: CompareMode;
  embed: boolean;
  gradient: boolean;
  glow: boolean;
  glowIntensity: number;
  angle: number;
  hueShift: number;
  lightnessDelta: number;
  neutralChroma: number;
  squircle: boolean;
  squircleScale: number;
  squircleShape: SquircleShape;
  bg: boolean;
  bgOpacity: number;
  bgMask: number;
  bgBlur: number;
  bgSaturate: number;
  caretWidth: number;
  trailLength: number;
  trailStyle: TrailStyle;
  trailFollowTheme: boolean;
  revealStyle: RevealStyle;
  particles: boolean;
  custom: CustomThemeDraft;
}

export const CARET_WIDTH_RANGE = Object.freeze({ minimum: 1, maximum: 16 });
export const TRAIL_LENGTH_RANGE = Object.freeze({ minimum: 2, maximum: 40 });

export const VALID_PALETTE_SLUGS: ReadonlySet<string> = new Set(
  WOODFISH_PALETTES.map((palette) => palette.slug)
);

export const BUILTIN_PRESET_SLUGS: ReadonlySet<string> = new Set([
  'dark',
  'dracula',
  'light',
  'black',
  'neon',
  'gemini-dark',
  'gemini-light',
]);

export const DEFAULT_LAB_STATE: Readonly<LabState> = Object.freeze({
  theme: 'dark',
  host: 'vscode',
  lang: 'zh',
  compare: 'after',
  embed: false,
  gradient: true,
  glow: true,
  glowIntensity: DEFAULT_GLOW.intensity,
  angle: DEFAULT_TEXT_GRADIENT.angle,
  hueShift: DEFAULT_TEXT_GRADIENT.hueShift,
  lightnessDelta: DEFAULT_TEXT_GRADIENT.lightnessDelta,
  neutralChroma: DEFAULT_TEXT_GRADIENT.neutralChroma,
  squircle: true,
  squircleScale: SQUIRCLE_K,
  squircleShape: 'squircle',
  bg: true,
  bgOpacity: DEFAULT_BACKGROUND.opacity,
  bgMask: DEFAULT_BACKGROUND.mask,
  bgBlur: DEFAULT_BACKGROUND.blur,
  bgSaturate: DEFAULT_BACKGROUND.saturate,
  caretWidth: 6,
  trailLength: 12,
  trailStyle: 'block',
  trailFollowTheme: false,
  revealStyle: 'fade',
  particles: true,
  custom: { ...DEFAULT_CUSTOM_DRAFT },
});

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 32 || !isValidCssColor(trimmed)) return fallback;
  const parsed = parseCssColor(trimmed);
  if (!parsed) return fallback;
  const toHex = (channel: number): string =>
    Math.round(clamp(channel, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(parsed.r)}${toHex(parsed.g)}${toHex(parsed.b)}`.toUpperCase();
}

export function normalizeThemeSlug(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_LAB_STATE.theme;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'custom') return 'custom';
  const stripped = normalized.startsWith('woodfish-') ? normalized.slice(9) : normalized;
  if (VALID_PALETTE_SLUGS.has(stripped)) return stripped;
  return DEFAULT_LAB_STATE.theme;
}

export function sanitizeDraftName(value: unknown, fallback = DEFAULT_CUSTOM_DRAFT.name): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = Array.from(value)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127 && ch !== '<' && ch !== '>' && ch !== '`';
    })
    .join('')
    .trim()
    .slice(0, 48);
  return cleaned || fallback;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function normalizeCustomDraft(
  input?: Partial<Record<keyof CustomThemeDraft, unknown>> | null
): CustomThemeDraft {
  const src = input ?? {};
  return {
    name: sanitizeDraftName(src.name, DEFAULT_CUSTOM_DRAFT.name),
    bg: normalizeHexColor(src.bg, DEFAULT_CUSTOM_DRAFT.bg),
    fg: normalizeHexColor(src.fg, DEFAULT_CUSTOM_DRAFT.fg),
    accent: normalizeHexColor(src.accent, DEFAULT_CUSTOM_DRAFT.accent),
    keyword: normalizeHexColor(src.keyword, DEFAULT_CUSTOM_DRAFT.keyword),
    func: normalizeHexColor(src.func, DEFAULT_CUSTOM_DRAFT.func),
    string: normalizeHexColor(src.string, DEFAULT_CUSTOM_DRAFT.string),
    type: normalizeHexColor(src.type, DEFAULT_CUSTOM_DRAFT.type),
    comment: normalizeHexColor(src.comment, DEFAULT_CUSTOM_DRAFT.comment),
  };
}

export function normalizeLabState(
  input?: Partial<Record<keyof LabState, unknown>> | null
): LabState {
  const src = input ?? {};
  const customInput =
    src.custom && typeof src.custom === 'object' && !Array.isArray(src.custom)
      ? (src.custom as Partial<Record<keyof CustomThemeDraft, unknown>>)
      : undefined;
  return {
    theme: normalizeThemeSlug(src.theme),
    host: sanitizeEnum(src.host, HOST_IDS, DEFAULT_LAB_STATE.host),
    lang: sanitizeEnum(src.lang, LANGS, DEFAULT_LAB_STATE.lang),
    compare: sanitizeEnum(src.compare, COMPARE_MODES, DEFAULT_LAB_STATE.compare),
    embed: sanitizeBoolean(src.embed, DEFAULT_LAB_STATE.embed),
    gradient: sanitizeBoolean(src.gradient, DEFAULT_LAB_STATE.gradient),
    glow: sanitizeBoolean(src.glow, DEFAULT_LAB_STATE.glow),
    glowIntensity: roundTo(
      sanitizeNumber(src.glowIntensity, DEFAULT_LAB_STATE.glowIntensity, GLOW_RANGES.intensity),
      2
    ),
    angle: Math.round(
      sanitizeNumber(src.angle, DEFAULT_LAB_STATE.angle, TEXT_GRADIENT_RANGES.angle)
    ),
    hueShift: Math.round(
      sanitizeNumber(src.hueShift, DEFAULT_LAB_STATE.hueShift, TEXT_GRADIENT_RANGES.hueShift)
    ),
    lightnessDelta: roundTo(
      sanitizeNumber(
        src.lightnessDelta,
        DEFAULT_LAB_STATE.lightnessDelta,
        TEXT_GRADIENT_RANGES.lightnessDelta
      ),
      3
    ),
    neutralChroma: roundTo(
      sanitizeNumber(
        src.neutralChroma,
        DEFAULT_LAB_STATE.neutralChroma,
        TEXT_GRADIENT_RANGES.neutralChroma
      ),
      3
    ),
    squircle: sanitizeBoolean(src.squircle, DEFAULT_LAB_STATE.squircle),
    squircleScale: roundTo(
      clamp(normalizeSquircleScale(src.squircleScale), SQUIRCLE_MIN_SCALE, SQUIRCLE_MAX_SCALE),
      2
    ),
    squircleShape: normalizeSquircleShape(
      typeof src.squircleShape === 'string' &&
        (SQUIRCLE_SHAPES as readonly string[]).includes(src.squircleShape)
        ? src.squircleShape
        : DEFAULT_LAB_STATE.squircleShape
    ),
    bg: sanitizeBoolean(src.bg, DEFAULT_LAB_STATE.bg),
    bgOpacity: roundTo(
      sanitizeNumber(src.bgOpacity, DEFAULT_LAB_STATE.bgOpacity, BACKGROUND_RANGES.opacity),
      2
    ),
    bgMask: roundTo(
      sanitizeNumber(src.bgMask, DEFAULT_LAB_STATE.bgMask, BACKGROUND_RANGES.mask),
      2
    ),
    bgBlur: Math.round(
      sanitizeNumber(src.bgBlur, DEFAULT_LAB_STATE.bgBlur, BACKGROUND_RANGES.blur)
    ),
    bgSaturate: Math.round(
      sanitizeNumber(src.bgSaturate, DEFAULT_LAB_STATE.bgSaturate, BACKGROUND_RANGES.saturate)
    ),
    caretWidth: Math.round(
      sanitizeNumber(src.caretWidth, DEFAULT_LAB_STATE.caretWidth, CARET_WIDTH_RANGE)
    ),
    trailLength: Math.round(
      sanitizeNumber(src.trailLength, DEFAULT_LAB_STATE.trailLength, TRAIL_LENGTH_RANGE)
    ),
    trailStyle: sanitizeEnum(src.trailStyle, TRAIL_STYLES, DEFAULT_LAB_STATE.trailStyle),
    trailFollowTheme: sanitizeBoolean(src.trailFollowTheme, DEFAULT_LAB_STATE.trailFollowTheme),
    revealStyle: sanitizeEnum(src.revealStyle, REVEAL_STYLES, DEFAULT_LAB_STATE.revealStyle),
    particles: sanitizeBoolean(src.particles, DEFAULT_LAB_STATE.particles),
    custom: normalizeCustomDraft(customInput),
  };
}
