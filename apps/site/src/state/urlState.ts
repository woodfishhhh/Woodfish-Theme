import {
  DEFAULT_CUSTOM_DRAFT,
  DEFAULT_LAB_STATE,
  LabState,
  normalizeHexColor,
  normalizeLabState,
} from './labState';

export const MAX_URL_SEARCH_LENGTH = 2048;

function parseFlag(raw: string | null, fallback: boolean): boolean {
  if (raw === null) return fallback;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
  return fallback;
}

function parseFiniteNumber(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 24) return fallback;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : fallback;
}

function parseHexParam(raw: string | null, fallback: string): string {
  if (raw === null) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 16) return fallback;
  const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return normalizeHexColor(candidate, fallback);
}

function encodeThemeParam(slug: string): string {
  return slug === 'custom' ? 'custom' : `woodfish-${slug}`;
}

function stripHash(hex: string): string {
  return hex.startsWith('#') ? hex.slice(1).toLowerCase() : hex.toLowerCase();
}

/**
 * Encodes a `LabState` into a compact, deterministic query string (without leading `?`).
 * Always emits canonical bounded values; omits unchanged defaults to keep shared URLs short.
 */
export function encodeUrlState(input: LabState): string {
  const state = normalizeLabState(input);
  const params = new URLSearchParams();

  params.set('theme', encodeThemeParam(state.theme));
  params.set('host', state.host);

  if (state.lang !== DEFAULT_LAB_STATE.lang) params.set('lang', state.lang);
  if (state.compare !== DEFAULT_LAB_STATE.compare) params.set('compare', state.compare);
  if (state.embed) params.set('embed', '1');

  if (state.gradient !== DEFAULT_LAB_STATE.gradient) {
    params.set('gradient', state.gradient ? '1' : '0');
  }
  if (state.glow !== DEFAULT_LAB_STATE.glow) {
    params.set('glow', state.glow ? '1' : '0');
  }
  if (state.glowIntensity !== DEFAULT_LAB_STATE.glowIntensity) {
    params.set('glowIntensity', String(state.glowIntensity));
  }
  if (state.angle !== DEFAULT_LAB_STATE.angle) params.set('angle', String(state.angle));
  if (state.hueShift !== DEFAULT_LAB_STATE.hueShift) {
    params.set('hueShift', String(state.hueShift));
  }
  if (state.lightnessDelta !== DEFAULT_LAB_STATE.lightnessDelta) {
    params.set('lightnessDelta', String(state.lightnessDelta));
  }
  if (state.neutralChroma !== DEFAULT_LAB_STATE.neutralChroma) {
    params.set('neutralChroma', String(state.neutralChroma));
  }

  if (state.squircle !== DEFAULT_LAB_STATE.squircle) {
    params.set('squircle', state.squircle ? '1' : '0');
  }
  if (state.squircleScale !== DEFAULT_LAB_STATE.squircleScale) {
    params.set('squircleScale', String(state.squircleScale));
  }
  if (state.squircleShape !== DEFAULT_LAB_STATE.squircleShape) {
    params.set('squircleShape', state.squircleShape);
  }

  if (state.bg !== DEFAULT_LAB_STATE.bg) params.set('bg', state.bg ? '1' : '0');
  if (state.bgOpacity !== DEFAULT_LAB_STATE.bgOpacity) {
    params.set('bgOpacity', String(state.bgOpacity));
  }
  if (state.bgMask !== DEFAULT_LAB_STATE.bgMask) params.set('bgMask', String(state.bgMask));
  if (state.bgBlur !== DEFAULT_LAB_STATE.bgBlur) params.set('bgBlur', String(state.bgBlur));
  if (state.bgSaturate !== DEFAULT_LAB_STATE.bgSaturate) {
    params.set('bgSaturate', String(state.bgSaturate));
  }

  if (state.caretWidth !== DEFAULT_LAB_STATE.caretWidth) {
    params.set('caretWidth', String(state.caretWidth));
  }
  if (state.trailLength !== DEFAULT_LAB_STATE.trailLength) {
    params.set('trailLength', String(state.trailLength));
  }
  if (state.trailStyle !== DEFAULT_LAB_STATE.trailStyle) {
    params.set('trailStyle', state.trailStyle);
  }
  if (state.trailFollowTheme !== DEFAULT_LAB_STATE.trailFollowTheme) {
    params.set('trailFollow', state.trailFollowTheme ? '1' : '0');
  }
  if (state.revealStyle !== DEFAULT_LAB_STATE.revealStyle) {
    params.set('reveal', state.revealStyle);
  }
  if (state.particles !== DEFAULT_LAB_STATE.particles) {
    params.set('particles', state.particles ? '1' : '0');
  }

  if (state.theme === 'custom') {
    const customPairs: Array<readonly [string, string, string]> = [
      ['cBg', state.custom.bg, DEFAULT_CUSTOM_DRAFT.bg],
      ['cFg', state.custom.fg, DEFAULT_CUSTOM_DRAFT.fg],
      ['cAcc', state.custom.accent, DEFAULT_CUSTOM_DRAFT.accent],
      ['cKw', state.custom.keyword, DEFAULT_CUSTOM_DRAFT.keyword],
      ['cFn', state.custom.func, DEFAULT_CUSTOM_DRAFT.func],
      ['cStr', state.custom.string, DEFAULT_CUSTOM_DRAFT.string],
      ['cTyp', state.custom.type, DEFAULT_CUSTOM_DRAFT.type],
      ['cCmt', state.custom.comment, DEFAULT_CUSTOM_DRAFT.comment],
    ];
    for (const [key, value, def] of customPairs) {
      if (value !== def) params.set(key, stripHash(value));
    }
    if (state.custom.name !== DEFAULT_CUSTOM_DRAFT.name) {
      params.set('cName', state.custom.name);
    }
  }

  const encoded = params.toString();
  return encoded.length <= MAX_URL_SEARCH_LENGTH
    ? encoded
    : encoded.slice(0, MAX_URL_SEARCH_LENGTH);
}

/**
 * Decodes any query string (including malformed, oversized, unknown-theme or NaN values)
 * into a strictly bounded `LabState`. Never throws.
 */
export function decodeUrlState(search: string): LabState {
  if (typeof search !== 'string' || !search.trim()) {
    return normalizeLabState(DEFAULT_LAB_STATE);
  }
  const bounded = search.slice(0, MAX_URL_SEARCH_LENGTH);
  const query = bounded.startsWith('?') ? bounded.slice(1) : bounded;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(query);
  } catch {
    return normalizeLabState(DEFAULT_LAB_STATE);
  }

  return normalizeLabState({
    theme: params.get('theme') ?? DEFAULT_LAB_STATE.theme,
    host: params.get('host') ?? DEFAULT_LAB_STATE.host,
    lang: params.get('lang') ?? DEFAULT_LAB_STATE.lang,
    compare: params.get('compare') ?? DEFAULT_LAB_STATE.compare,
    embed: parseFlag(params.get('embed'), DEFAULT_LAB_STATE.embed),
    gradient: parseFlag(params.get('gradient'), DEFAULT_LAB_STATE.gradient),
    glow: parseFlag(params.get('glow'), DEFAULT_LAB_STATE.glow),
    glowIntensity: parseFiniteNumber(params.get('glowIntensity'), DEFAULT_LAB_STATE.glowIntensity),
    angle: parseFiniteNumber(params.get('angle'), DEFAULT_LAB_STATE.angle),
    hueShift: parseFiniteNumber(params.get('hueShift'), DEFAULT_LAB_STATE.hueShift),
    lightnessDelta: parseFiniteNumber(
      params.get('lightnessDelta'),
      DEFAULT_LAB_STATE.lightnessDelta
    ),
    neutralChroma: parseFiniteNumber(params.get('neutralChroma'), DEFAULT_LAB_STATE.neutralChroma),
    squircle: parseFlag(params.get('squircle'), DEFAULT_LAB_STATE.squircle),
    squircleScale: parseFiniteNumber(params.get('squircleScale'), DEFAULT_LAB_STATE.squircleScale),
    squircleShape: params.get('squircleShape') ?? DEFAULT_LAB_STATE.squircleShape,
    bg: parseFlag(params.get('bg'), DEFAULT_LAB_STATE.bg),
    bgOpacity: parseFiniteNumber(params.get('bgOpacity'), DEFAULT_LAB_STATE.bgOpacity),
    bgMask: parseFiniteNumber(params.get('bgMask'), DEFAULT_LAB_STATE.bgMask),
    bgBlur: parseFiniteNumber(params.get('bgBlur'), DEFAULT_LAB_STATE.bgBlur),
    bgSaturate: parseFiniteNumber(params.get('bgSaturate'), DEFAULT_LAB_STATE.bgSaturate),
    caretWidth: parseFiniteNumber(params.get('caretWidth'), DEFAULT_LAB_STATE.caretWidth),
    trailLength: parseFiniteNumber(params.get('trailLength'), DEFAULT_LAB_STATE.trailLength),
    trailStyle: params.get('trailStyle') ?? DEFAULT_LAB_STATE.trailStyle,
    trailFollowTheme: parseFlag(params.get('trailFollow'), DEFAULT_LAB_STATE.trailFollowTheme),
    revealStyle: params.get('reveal') ?? DEFAULT_LAB_STATE.revealStyle,
    particles: parseFlag(params.get('particles'), DEFAULT_LAB_STATE.particles),
    custom: {
      name: params.get('cName') ?? DEFAULT_CUSTOM_DRAFT.name,
      bg: parseHexParam(params.get('cBg'), DEFAULT_CUSTOM_DRAFT.bg),
      fg: parseHexParam(params.get('cFg'), DEFAULT_CUSTOM_DRAFT.fg),
      accent: parseHexParam(params.get('cAcc'), DEFAULT_CUSTOM_DRAFT.accent),
      keyword: parseHexParam(params.get('cKw'), DEFAULT_CUSTOM_DRAFT.keyword),
      func: parseHexParam(params.get('cFn'), DEFAULT_CUSTOM_DRAFT.func),
      string: parseHexParam(params.get('cStr'), DEFAULT_CUSTOM_DRAFT.string),
      type: parseHexParam(params.get('cTyp'), DEFAULT_CUSTOM_DRAFT.type),
      comment: parseHexParam(params.get('cCmt'), DEFAULT_CUSTOM_DRAFT.comment),
    },
  });
}
