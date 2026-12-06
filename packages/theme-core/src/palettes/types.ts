import { CursorParams } from '../effects/params';

export type PaletteTone = 'light' | 'dark';

export interface PaletteUiColors {
  bg: string;
  bgAlt: string;
  bgDeep: string;
  bgWidget: string;
  border: string;
  fg: string;
  fgMuted: string;
  fgSubtle: string;
  lineHighlight: string;
  selection: string;
  selectionInactive: string;
  findMatch: string;
  accent: string;
  accentFg: string;
  accent2: string;
  error: string;
  warning: string;
  info: string;
  success: string;
}

export interface PaletteTokenColors {
  keyword: string;
  storage: string;
  function: string;
  type: string;
  string: string;
  number: string;
  parameter: string;
  variable: string;
  property: string;
  decorator: string;
  operator: string;
  punctuation: string;
  comment: string;
  tag: string;
  attribute: string;
  regexp: string;
  escape: string;
  namespace: string;
  macro: string;
  self: string;
  invalid: string;
}

export type PaletteTokenRole = keyof PaletteTokenColors;

export interface PaletteEffectMeta {
  activityBadgeGradient: string;
  activityBadgeTextColor?: string;
  tabBorderGradient: string;
  runtime?: {
    activityBadgeShadow?: string;
    tabBorderShadow?: string;
    tabBorderAnimationDuration?: string;
    cursorDefaults?: Partial<CursorParams>;
  };
}

export interface WoodfishPalette {
  slug: string;
  label: string;
  type: PaletteTone;
  ui: PaletteUiColors;
  tokens: PaletteTokenColors;
  /** 16 terminal colors: 8 normal followed by 8 bright. */
  ansi: string[];
  meta: PaletteEffectMeta;
}

export const PALETTE_UI_KEYS: readonly (keyof PaletteUiColors)[] = [
  'bg',
  'bgAlt',
  'bgDeep',
  'bgWidget',
  'border',
  'fg',
  'fgMuted',
  'fgSubtle',
  'lineHighlight',
  'selection',
  'selectionInactive',
  'findMatch',
  'accent',
  'accentFg',
  'accent2',
  'error',
  'warning',
  'info',
  'success',
];

export const PALETTE_TOKEN_KEYS: readonly PaletteTokenRole[] = [
  'keyword',
  'storage',
  'function',
  'type',
  'string',
  'number',
  'parameter',
  'variable',
  'property',
  'decorator',
  'operator',
  'punctuation',
  'comment',
  'tag',
  'attribute',
  'regexp',
  'escape',
  'namespace',
  'macro',
  'self',
  'invalid',
];

function mapKeys<K extends string>(keys: readonly K[], values: string): Record<K, string> {
  const parts = values.split(' ');
  const out = {} as Record<K, string>;
  for (let i = 0; i < keys.length; i += 1) {
    out[keys[i]] = parts[i];
  }
  return out;
}

/** Compact tuple for cursorDefaults: [duration, space-separated stops, borderRadius, glowBlur, glowOpacity]. */
export type CompactCursorDefaults = readonly [number, string, number, number, number];

/** Builds a `WoodfishPalette` from compact space-separated UI, token and ANSI color rows. */
export function definePalette(
  slug: string,
  label: string,
  type: PaletteTone,
  ui: string,
  tokens: string,
  ansi: string,
  meta: PaletteEffectMeta,
  cursor?: CompactCursorDefaults
): WoodfishPalette {
  const resolvedMeta: PaletteEffectMeta = cursor
    ? {
        ...meta,
        runtime: {
          ...meta.runtime,
          cursorDefaults: {
            animationDuration: cursor[0],
            gradientStops: cursor[1].split(' '),
            borderRadius: cursor[2],
            glowBlur: cursor[3],
            glowOpacity: cursor[4],
          },
        },
      }
    : meta;
  return {
    slug,
    label,
    type,
    ui: mapKeys(PALETTE_UI_KEYS, ui),
    tokens: mapKeys(PALETTE_TOKEN_KEYS, tokens),
    ansi: ansi.split(' '),
    meta: resolvedMeta,
  };
}
