import {
  DEFAULT_ANCHOR_HUE,
  GradientPreset,
  TokenGradientColors,
  deriveTokenGradient,
  isPunctuationOnly,
  pickAccentHue,
  rankPaletteAnchorHue,
} from '@woodfish/theme-core';
import { RUN_VARIABLES, clearRunVariables, linkGradientRuns } from './gradientRuns';

export interface TextGradientParams {
  hueShift: number;
  lightnessDelta: number;
  neutralChroma: number;
}

export interface GradientContext {
  background: string | null;
  foreground: string | null;
  preset: GradientPreset | null;
}

const NO_CONTEXT: GradientContext = { background: null, foreground: null, preset: null };

export interface ThemeSignatureHelpers {
  tokenPaletteSignature: () => string;
}

export interface TextGradientEngineOptions {
  tokenSelector: string;
  rootSelector: string;
  acceptToken?: (token: HTMLElement) => boolean;
  mapColor?: (cssColor: string, token: HTMLElement) => string;
  params: TextGradientParams;
  gradientContext?: () => GradientContext;
  continuousRuns?: boolean;
  observeDocument?: boolean;
  accentVariables: readonly string[];
  themeAttributes: readonly string[];
  themeSignature: (helpers: ThemeSignatureHelpers) => string;
  pollIntervalMs?: number;
  maxTokensPerFrame?: number;
}

export interface TextGradientEngine {
  refresh: () => void;
  update: (params: TextGradientParams) => void;
  observeRoot: (root: Element | ShadowRoot) => void;
  dispose: () => void;
}

export const TOKEN_MARKER_ATTRIBUTE = 'data-woodfish-overlay-token';
export const TOKEN_VARIABLES = {
  gradientStops: '--woodfish-overlay-gradient-stops',
  gradientAngle: '--woodfish-overlay-gradient-angle',
  gradientBase: '--woodfish-overlay-gradient-base',
  glowNear: '--woodfish-overlay-glow-near',
  glowMid: '--woodfish-overlay-glow-mid',
  glowFar: '--woodfish-overlay-glow-far',
  punctuationGlowNear: '--woodfish-overlay-punctuation-glow-near',
  punctuationGlowFar: '--woodfish-overlay-punctuation-glow-far',
} as const;

const ALL_TOKEN_VARS = [...Object.values(TOKEN_VARIABLES), ...Object.values(RUN_VARIABLES)];

export function formatGradientStops(stops: readonly string[]): string {
  const last = Math.max(1, stops.length - 1);
  return stops.map((s, i) => `${s} ${Number(((100 * i) / last).toFixed(2))}%`).join(', ');
}

interface CachedTokenPaint {
  colors: TokenGradientColors;
  stopsCss: string;
  angleCss: string;
}

export function startTextGradientEngine(options: TextGradientEngineOptions): TextGradientEngine {
  const { tokenSelector, rootSelector } = options;
  const acceptToken = options.acceptToken ?? ((): boolean => true);
  const maxTokens = options.maxTokensPerFrame ?? 600;
  const pollMs = options.pollIntervalMs ?? 1200;
  const continuousRuns = options.continuousRuns ?? true;
  const observeDocument = options.observeDocument ?? true;
  let settings: TextGradientParams = { ...options.params };
  const pendingTokens = new Set<HTMLElement>();
  const pendingDiscovery = new Set<Element>();
  const tokenState = new WeakMap<
    HTMLElement,
    { profileVersion: number; cssColor: string; punctuation: boolean }
  >();
  const colorCache = new Map<string, CachedTokenPaint | null>();
  const viewLineObservers = new Map<Element | ShadowRoot, MutationObserver>();
  let anchorHue = DEFAULT_ANCHOR_HUE;
  let context: GradientContext = NO_CONTEXT;
  let profileVersion = 0;
  let frameId = 0;
  let flushing = false;
  let profileRefreshTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let themeInterval: ReturnType<typeof globalThis.setInterval> | null = null;
  let hasTokenPalette = false;
  let disposed = false;

  const isHidden = (): boolean => document.hidden === true || document.visibilityState === 'hidden';

  function deriveTokenPaint(cssColor: string, punctuation: boolean): CachedTokenPaint | null {
    const key = `${cssColor}|${settings.hueShift}|${settings.lightnessDelta}|${settings.neutralChroma}|${punctuation ? 1 : 0}`;
    const cached = colorCache.get(key);
    if (cached !== undefined) return cached;
    const colors = deriveTokenGradient(cssColor, {
      ...settings,
      anchorHue,
      punctuation,
      background: context.background,
      foreground: context.foreground,
      preset: context.preset,
    });
    const entry: CachedTokenPaint | null = colors
      ? {
          colors,
          stopsCss: formatGradientStops(colors.stops),
          angleCss: colors.angle === null ? 'initial' : `${colors.angle}deg`,
        }
      : null;
    if (entry) {
      if (colorCache.size >= 512) colorCache.clear();
      colorCache.set(key, entry);
    }
    return entry;
  }

  function applyToken(token: HTMLElement): void {
    if (!token.isConnected) return;
    if (!acceptToken(token)) {
      token.removeAttribute(TOKEN_MARKER_ATTRIBUTE);
      clearRunVariables(token);
      tokenState.delete(token);
      return;
    }
    const computed = getComputedStyle(token).color;
    const cssColor = options.mapColor ? options.mapColor(computed, token) : computed;
    const punctuation = isPunctuationOnly(token.textContent || '');
    const prev = tokenState.get(token);
    if (
      prev &&
      prev.profileVersion === profileVersion &&
      prev.cssColor === cssColor &&
      prev.punctuation === punctuation
    ) {
      return;
    }
    const paint = deriveTokenPaint(cssColor, punctuation);
    if (!paint) {
      token.removeAttribute(TOKEN_MARKER_ATTRIBUTE);
      clearRunVariables(token);
      return;
    }
    const { colors } = paint;
    const { style, dataset } = token;
    style.setProperty(TOKEN_VARIABLES.gradientStops, paint.stopsCss);
    style.setProperty(TOKEN_VARIABLES.gradientAngle, paint.angleCss);
    style.setProperty(TOKEN_VARIABLES.gradientBase, colors.base);
    style.setProperty(TOKEN_VARIABLES.glowNear, colors.glowNear);
    style.setProperty(TOKEN_VARIABLES.glowMid, colors.glowMid);
    style.setProperty(TOKEN_VARIABLES.glowFar, colors.glowFar);
    style.setProperty(TOKEN_VARIABLES.punctuationGlowNear, colors.punctuationNear);
    style.setProperty(TOKEN_VARIABLES.punctuationGlowFar, colors.punctuationFar);
    dataset.woodfishOverlayToken = 'true';
    dataset.woodfishNeutral = colors.neutral ? 'true' : 'false';
    dataset.woodfishPunctuation = punctuation ? 'true' : 'false';
    dataset.woodfishPreset = colors.preset ? 'true' : 'false';
    tokenState.set(token, { profileVersion, cssColor, punctuation });
  }

  function runKey(el: Element): string | null {
    const token = el as HTMLElement;
    if (token.dataset?.woodfishOverlayToken !== 'true') return null;
    const state = tokenState.get(token);
    return state && state.profileVersion === profileVersion ? state.cssColor : null;
  }

  function scheduleFrame(): void {
    if (frameId === 0 && !flushing && !disposed) frameId = requestAnimationFrame(flushTokens);
  }

  function isInsideObservedRoot(node: Node): boolean {
    if (viewLineObservers.size === 0) return false;
    for (let cur: Node | null = node; cur; cur = cur.parentNode) {
      if (cur instanceof Element && viewLineObservers.has(cur)) return true;
    }
    return false;
  }

  function flushTokens(): void {
    frameId = 0;
    if (disposed) {
      pendingDiscovery.clear();
      pendingTokens.clear();
      return;
    }
    flushing = true;
    try {
      for (const node of pendingDiscovery) {
        pendingDiscovery.delete(node);
        if (node.isConnected && !isInsideObservedRoot(node)) discoverViewLines(node);
      }
      if (pendingTokens.size > 0) {
        let processed = 0;
        const touchedParents = new Set<Element>();
        for (const token of pendingTokens) {
          pendingTokens.delete(token);
          applyToken(token);
          if (continuousRuns && token.isConnected && token.parentElement) {
            touchedParents.add(token.parentElement);
          }
          if (++processed >= maxTokens) break;
        }
        for (const parent of touchedParents) linkGradientRuns(parent, runKey);
      }
    } finally {
      flushing = false;
    }
    if (!disposed && (pendingTokens.size > 0 || pendingDiscovery.size > 0)) scheduleFrame();
  }

  function queueToken(token: HTMLElement): void {
    pendingTokens.add(token);
    scheduleFrame();
  }

  function queueTokensFromNode(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const token = node.parentElement?.closest<HTMLElement>(tokenSelector);
      if (token) queueToken(token);
      return;
    }
    if (typeof ShadowRoot !== 'undefined' && node instanceof ShadowRoot) {
      for (const t of node.querySelectorAll<HTMLElement>(tokenSelector)) queueToken(t);
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.matches(tokenSelector)) queueToken(node as HTMLElement);
    for (const t of node.querySelectorAll<HTMLElement>(tokenSelector)) queueToken(t);
  }

  function attachViewLines(root: Element | ShadowRoot): void {
    if (viewLineObservers.has(root)) return;
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData' || r.type === 'attributes') queueTokensFromNode(r.target);
        else for (const n of r.addedNodes) queueTokensFromNode(n);
      }
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    viewLineObservers.set(root, observer);
    queueTokensFromNode(root);
    if (!hasTokenPalette) scheduleProfileRefresh();
  }

  function pruneViewLines(): void {
    for (const [root, obs] of viewLineObservers) {
      if (!root.isConnected) {
        obs.disconnect();
        viewLineObservers.delete(root);
      }
    }
  }

  function discoverViewLines(node: Node): void {
    if (!(node instanceof Element)) return;
    if (node.matches(rootSelector)) attachViewLines(node);
    for (const root of node.querySelectorAll(rootSelector)) attachViewLines(root);
  }

  function* iterTokens(): Iterable<Element> {
    if (observeDocument) {
      for (const t of document.querySelectorAll(tokenSelector)) yield t;
      return;
    }
    for (const root of viewLineObservers.keys()) {
      for (const t of root.querySelectorAll(tokenSelector)) yield t;
    }
  }

  function resolveAnchorHue(): number {
    const tokenColors: string[] = [];
    for (const token of iterTokens()) {
      const text = (token.textContent || '').replace(/\u00a0/g, ' ').trim();
      if (text && !isPunctuationOnly(text)) tokenColors.push(getComputedStyle(token).color);
    }
    const paletteHue = rankPaletteAnchorHue(tokenColors);
    hasTokenPalette = paletteHue !== null;
    if (paletteHue !== null) return paletteHue;
    const styles = [getComputedStyle(document.documentElement), getComputedStyle(document.body)];
    return (
      pickAccentHue(
        styles.flatMap((s) => options.accentVariables.map((name) => s.getPropertyValue(name)))
      ) ?? DEFAULT_ANCHOR_HUE
    );
  }

  function refreshProfile(): void {
    if (disposed) return;
    if (profileRefreshTimer !== null) {
      globalThis.clearTimeout(profileRefreshTimer);
      profileRefreshTimer = null;
    }
    anchorHue = resolveAnchorHue();
    context = options.gradientContext ? options.gradientContext() : NO_CONTEXT;
    profileVersion += 1;
    colorCache.clear();
    pruneViewLines();
    for (const root of viewLineObservers.keys()) queueTokensFromNode(root);
    document.documentElement.dataset.woodfishOverlayProfile = `h${anchorHue.toFixed(1)}`;
  }

  function scheduleProfileRefresh(): void {
    if (profileRefreshTimer === null)
      profileRefreshTimer = globalThis.setTimeout(refreshProfile, 60);
  }

  function tokenPaletteSignature(): string {
    const palette = new Map<string, string>();
    for (const token of iterTokens()) {
      const cls = token.className;
      if (typeof cls !== 'string' || palette.has(cls)) continue;
      palette.set(cls, getComputedStyle(token).color);
      if (palette.size >= 24) break;
    }
    return [...palette.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([c, col]) => `${c}:${col}`)
      .join(',');
  }

  const signatureHelpers: ThemeSignatureHelpers = { tokenPaletteSignature };
  const themeSignature = (): string => options.themeSignature(signatureHelpers);

  let discoveryObserver: MutationObserver | null = null;
  if (observeDocument) {
    discoveryObserver = new MutationObserver((records) => {
      for (const r of records) {
        if (isInsideObservedRoot(r.target)) continue;
        for (const n of r.addedNodes) {
          if (n instanceof Element) {
            pendingDiscovery.add(n);
            scheduleFrame();
          }
        }
      }
    });
    discoveryObserver.observe(document.body, { childList: true, subtree: true });
    for (const root of document.querySelectorAll(rootSelector)) attachViewLines(root);
  }

  let lastThemeSignature = themeSignature();
  const themeObserver = new MutationObserver(scheduleProfileRefresh);
  const attrFilter = [...options.themeAttributes];
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: attrFilter,
  });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: attrFilter });

  function pollTheme(): void {
    if (disposed || isHidden()) return;
    pruneViewLines();
    if (!observeDocument && viewLineObservers.size === 0) return;
    const next = themeSignature();
    if (next !== lastThemeSignature) {
      lastThemeSignature = next;
      scheduleProfileRefresh();
    }
  }
  const startPolling = (): void => {
    if (!disposed && themeInterval === null && !isHidden()) {
      themeInterval = globalThis.setInterval(pollTheme, pollMs);
    }
  };
  const stopPolling = (): void => {
    if (themeInterval !== null) {
      globalThis.clearInterval(themeInterval);
      themeInterval = null;
    }
  };
  const onVisibility = (): void => {
    if (disposed) return;
    if (isHidden()) stopPolling();
    else {
      pollTheme();
      startPolling();
    }
  };

  document.addEventListener?.('visibilitychange', onVisibility);
  startPolling();
  refreshProfile();

  return {
    refresh: refreshProfile,
    update(params: TextGradientParams): void {
      settings = { ...params };
      refreshProfile();
    },
    observeRoot(root: Element | ShadowRoot): void {
      if (!disposed) attachViewLines(root);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      discoveryObserver?.disconnect();
      themeObserver.disconnect();
      document.removeEventListener?.('visibilitychange', onVisibility);
      for (const obs of viewLineObservers.values()) obs.disconnect();
      viewLineObservers.clear();
      colorCache.clear();
      pendingDiscovery.clear();
      pendingTokens.clear();
      stopPolling();
      if (profileRefreshTimer !== null) globalThis.clearTimeout(profileRefreshTimer);
      if (frameId !== 0) cancelAnimationFrame(frameId);
      delete document.documentElement.dataset.woodfishOverlayProfile;
    },
  };
}

export function clearTextGradientMarks(root: ParentNode = document): void {
  for (const token of root.querySelectorAll<HTMLElement>(`[${TOKEN_MARKER_ATTRIBUTE}]`)) {
    token.removeAttribute(TOKEN_MARKER_ATTRIBUTE);
    delete token.dataset.woodfishNeutral;
    delete token.dataset.woodfishPunctuation;
    delete token.dataset.woodfishPreset;
    for (const v of ALL_TOKEN_VARS) token.style.removeProperty(v);
    if (token.getAttribute('style') === '') token.removeAttribute('style');
  }
}
