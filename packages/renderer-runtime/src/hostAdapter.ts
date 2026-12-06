import { EffectValues, WoodfishPalette, findGradientPreset } from '@woodfish/theme-core';
import { ACRYLIC_FILTER_ID, mountAcrylicFilter } from './acrylic';
import { placeCaretLayer } from './caretLayer';
import { Disposer } from './disposers';
import { EffectHostApi, EffectTheme } from './effectHost';
import { startReveal } from './reveal';
import {
  SQUIRCLE_K,
  SquircleShape,
  normalizeSquircleScale,
  normalizeSquircleShape,
} from './squircle';
import { ClipRect, StreamWatcher, watchStream } from './textEvents';
import { buildNoiseDataUri } from './tokenCss';

const HEX = /#[0-9a-f]{6}\b/gi;
const STREAM_POLL_MS = 400;

/** Shared helpers exposed as `ctx.lib` across Codex and dsh hosts. */
export const SHARED_EFFECT_LIB: Readonly<Record<string, unknown>> = Object.freeze({
  placeCaretLayer,
  startReveal,
  mountAcrylicFilter,
  acrylicFilterId: ACRYLIC_FILTER_ID,
  noiseDataUri: buildNoiseDataUri,
});

export interface SquircleView {
  enabled: boolean;
  scale: number;
  shape: SquircleShape;
  scanHardcoded: boolean;
}

export function normalizeSquircleView(
  input: EffectValues | boolean | null | undefined
): SquircleView {
  if (typeof input === 'boolean') {
    return { enabled: input, scale: SQUIRCLE_K, shape: 'squircle', scanHardcoded: true };
  }
  if (!input) {
    return { enabled: false, scale: SQUIRCLE_K, shape: 'squircle', scanHardcoded: true };
  }
  return {
    enabled: input.enabled !== false,
    scale: normalizeSquircleScale(input.scale),
    shape: normalizeSquircleShape(input.shape),
    scanHardcoded: input.scanHardcoded !== false,
  };
}

export interface HostEffectThemeOptions {
  mode: 'dark' | 'light';
  palette: WoodfishPalette | null;
  styleRoot: Element;
  accentVar: string;
  accentFallback: string;
  bgVar: string;
  darkBgFallback: string;
  fgVar?: string;
}

/** Builds an `EffectTheme` from a Woodfish palette with computed CSS fallbacks. */
export function resolveHostEffectTheme(opts: HostEffectThemeOptions): EffectTheme {
  const { mode, palette, styleRoot } = opts;
  const style = getComputedStyle(styleRoot);
  const v = (name: string): string => style.getPropertyValue(name).trim();
  const accent = palette?.ui.accent ?? (v(opts.accentVar) || opts.accentFallback);
  const accent2 = palette?.ui.accent2 ?? accent;
  const background =
    palette?.ui.bg ?? (v(opts.bgVar) || (mode === 'dark' ? opts.darkBgFallback : '#ffffff'));
  const foreground =
    palette?.ui.fg ??
    ((opts.fgVar ? v(opts.fgVar) : getComputedStyle(document.body).color) ||
      (mode === 'dark' ? '#ffffff' : '#000000'));
  const cursor = palette?.meta.runtime?.cursorDefaults?.gradientStops ?? null;
  const tab = palette?.meta.tabBorderGradient
    ? (palette.meta.tabBorderGradient.match(HEX) ?? [])
    : [];
  const preset = palette ? findGradientPreset(palette.slug) : null;
  const tuned = preset?.tokens[preset.foreground];
  return {
    mode,
    stops: cursor ?? (tab.length > 1 ? tab : [accent, accent2]),
    accent,
    accent2,
    background,
    foreground,
    cursor: cursor ? [...cursor] : null,
    reply: tuned ? `linear-gradient(${tuned.angle}deg, ${tuned.stops.join(', ')})` : null,
  };
}

export interface StreamingTrackerOptions {
  findReply: () => Element | null;
  cover: (reply: Element) => (area: ClipRect) => ClipRect;
  attributeFilter: string[];
}

/** Feeds an effect host with streaming reply insert/caret/end events across Codex and dsh. */
export function trackHostStreaming(
  host: EffectHostApi,
  options: StreamingTrackerOptions
): Disposer {
  let reply: Element | null = null;
  let watcher: StreamWatcher | null = null;
  let timer: ReturnType<typeof globalThis.setInterval> | null = null;
  let disposed = false;

  const isHidden = (): boolean => document.hidden === true || document.visibilityState === 'hidden';
  const end = (): void => {
    watcher?.dispose();
    watcher = null;
    if (reply) {
      reply = null;
      host.caret({ x: 0, y: 0, width: 0, height: 0, source: 'ai', visible: false });
      host.streamEnd({ source: 'ai' });
    }
  };
  const tick = (): void => {
    if (disposed || isHidden()) return;
    const next = options.findReply();
    if (next === reply) {
      watcher?.reposition();
      return;
    }
    end();
    if (next) {
      reply = next;
      watcher = watchStream(next, host, { cover: options.cover(next) });
    }
  };
  const startPoll = (): void => {
    if (!disposed && timer === null && !isHidden()) {
      timer = globalThis.setInterval(tick, STREAM_POLL_MS);
    }
  };
  const stopPoll = (): void => {
    if (timer !== null) {
      globalThis.clearInterval(timer);
      timer = null;
    }
  };
  const onVisibility = (): void => {
    if (disposed) return;
    if (isHidden()) stopPoll();
    else {
      tick();
      startPoll();
    }
  };
  const onScroll = (): void => watcher?.reposition();
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  const changes = new MutationObserver(tick);
  if (document.body) {
    changes.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: options.attributeFilter,
    });
  }
  startPoll();
  tick();
  return () => {
    disposed = true;
    stopPoll();
    document.removeEventListener('visibilitychange', onVisibility);
    changes.disconnect();
    document.removeEventListener('scroll', onScroll, { capture: true });
    end();
  };
}
