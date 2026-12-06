import { clearTextGradientMarks, TextGradientEngine } from '@woodfish/renderer-runtime';
import { PaletteTokenRole, WoodfishPalette, parseCssColor } from '@woodfish/theme-core';
import { CODEX_SELECTORS, selectorOf } from '../selectors';

export const DIFF_STYLE_ATTRIBUTE = 'data-woodfish-codex-diff';
export const DIFF_TOKEN_SELECTOR = '[data-diff] [data-line] span[style*="color"]';
export const isDiffToken = (token: HTMLElement): boolean => token.firstElementChild === null;

const DIFF_HOST_SELECTOR = CODEX_SELECTORS.diff.selectors.join(', ');
const IGNORED_DIFF_CONTAINERS = [
  selectorOf('assistantMarkdown'),
  selectorOf('codeBlockSource'),
  selectorOf('userMessage'),
  selectorOf('composer'),
  selectorOf('sidebar'),
  '[data-woodfish-effects-layer]',
  '[data-woodfish-codex-settings]',
].join(', ');
const SCAN_DELAY_MS = 150;
const MAX_PENDING_HOSTS = 64;
const PENDING_RETRY_DELAYS_MS: readonly number[] = [150, 300, 600, 1200, 2400, 4800];
const DIFF_CUSTOM_ELEMENTS: readonly string[] = CODEX_SELECTORS.diff.selectors.filter((s) =>
  /^[a-z][a-z0-9._-]*-[a-z0-9._-]*$/.test(s)
);

const DIFF_THEME_ROLES: Readonly<Record<string, PaletteTokenRole | 'text'>> = {
  '#F67576': 'keyword',
  '#B06DFF': 'type',
  '#FA994C': 'variable',
  '#6DCBF4': 'number',
  '#85DF7B': 'string',
  '#999999': 'comment',
  '#FCFCFC': 'text',
  '#AF00DB': 'keyword',
  '#0000FF': 'storage',
  '#001080': 'variable',
  '#267F99': 'type',
  '#795E26': 'function',
  '#A31515': 'string',
  '#008000': 'comment',
  '#098658': 'number',
  '#0451A5': 'number',
  '#800000': 'tag',
  '#E50000': 'property',
  '#000000': 'text',
  '#C586C0': 'keyword',
  '#569CD6': 'storage',
  '#9CDCFE': 'variable',
  '#4EC9B0': 'type',
  '#DCDCAA': 'function',
  '#CE9178': 'string',
  '#6A9955': 'comment',
  '#B5CEA8': 'number',
  '#D4D4D4': 'text',
};

const toHex = (cssColor: string): string | null => {
  const c = parseCssColor(cssColor);
  if (!c) return null;
  const h = (v: number): string => Math.round(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
};

export function mapDiffColor(cssColor: string, palette: WoodfishPalette | null): string {
  if (!palette) return cssColor;
  const hex = toHex(cssColor);
  const role = hex ? DIFF_THEME_ROLES[hex] : undefined;
  return !role ? cssColor : role === 'text' ? palette.ui.fg : palette.tokens[role];
}

export interface DiffDecorator {
  setEngine: (engine: TextGradientEngine | null) => void;
  setCss: (css: string) => void;
  dispose: () => void;
}

export function startDiffDecorator(
  nodeAttributes: Readonly<Record<string, string>> = {}
): DiffDecorator {
  const roots = new Map<ShadowRoot, HTMLStyleElement | null>();
  const pendingHosts = new Map<Element, number>();
  const watchedDefinitions = new Set<string>();
  let engine: TextGradientEngine | null = null;
  let css = '';
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let retryTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let retryDelay: number | null = null;
  let disposed = false;

  const applyCss = (root: ShadowRoot): void => {
    let style = roots.get(root) ?? null;
    if (!css) {
      style?.remove();
      roots.set(root, null);
      return;
    }
    if (!style || !style.isConnected) {
      style = document.createElement('style');
      style.setAttribute(DIFF_STYLE_ATTRIBUTE, 'true');
      for (const [k, v] of Object.entries(nodeAttributes)) style.setAttribute(k, v);
      root.append(style);
      roots.set(root, style);
    }
    if (style.textContent !== css) style.textContent = css;
  };

  const attachRoot = (root: ShadowRoot): void => {
    if (roots.has(root)) return;
    roots.set(root, null);
    applyCss(root);
    engine?.observeRoot(root);
  };

  const clearRetryTimer = (): void => {
    if (retryTimer !== null) globalThis.clearTimeout(retryTimer);
    retryTimer = retryDelay = null;
  };

  const schedulePending = (): void => {
    if (disposed || !pendingHosts.size) return clearRetryTimer();
    const minAttempt = Math.min(...pendingHosts.values());
    if (minAttempt >= PENDING_RETRY_DELAYS_MS.length) {
      pendingHosts.clear();
      return clearRetryTimer();
    }
    const nextDelay = PENDING_RETRY_DELAYS_MS[minAttempt];
    if (retryTimer !== null && retryDelay !== null && retryDelay <= nextDelay) return;
    clearRetryTimer();
    retryDelay = nextDelay;
    retryTimer = globalThis.setTimeout(checkPending, nextDelay);
  };

  const checkPending = (): void => {
    retryTimer = retryDelay = null;
    if (disposed) return;
    for (const [host, attempt] of [...pendingHosts]) {
      if (!host.isConnected) pendingHosts.delete(host);
      else if (host.shadowRoot) {
        pendingHosts.delete(host);
        attachRoot(host.shadowRoot);
      } else if (attempt + 1 >= PENDING_RETRY_DELAYS_MS.length) pendingHosts.delete(host);
      else pendingHosts.set(host, attempt + 1);
    }
    schedulePending();
  };

  const watchDefinitions = (): void => {
    if (disposed || typeof customElements?.whenDefined !== 'function') return;
    for (const tag of DIFF_CUSTOM_ELEMENTS) {
      if (watchedDefinitions.has(tag)) continue;
      watchedDefinitions.add(tag);
      if (typeof customElements.get === 'function' && customElements.get(tag) !== undefined)
        continue;
      void customElements
        .whenDefined(tag)
        .then(() => {
          if (!disposed) {
            checkPending();
            schedule();
          }
        })
        .catch(() => undefined);
    }
  };

  const scan = (): void => {
    timer = null;
    if (disposed) return;
    for (const r of roots.keys()) if (!r.isConnected) roots.delete(r);
    for (const h of pendingHosts.keys()) if (!h.isConnected) pendingHosts.delete(h);
    for (const host of document.querySelectorAll(DIFF_HOST_SELECTOR)) {
      if (host.shadowRoot) {
        pendingHosts.delete(host);
        attachRoot(host.shadowRoot);
      } else if (
        host.isConnected &&
        !pendingHosts.has(host) &&
        pendingHosts.size < MAX_PENDING_HOSTS
      ) {
        pendingHosts.set(host, 0);
      }
    }
    if (pendingHosts.size) watchDefinitions();
    schedulePending();
  };

  const schedule = (): void => {
    if (timer === null && !disposed) timer = globalThis.setTimeout(scan, SCAN_DELAY_MS);
  };

  const hasRelevantMutation = (records: readonly MutationRecord[]): boolean => {
    for (const r of roots.keys()) if (!r.isConnected) return true;
    for (const record of records) {
      if (!record.addedNodes.length) continue;
      if (record.target instanceof Element && record.target.closest(IGNORED_DIFF_CONTAINERS))
        continue;
      for (const node of record.addedNodes) {
        if (
          node instanceof Element &&
          (node.matches(DIFF_HOST_SELECTOR) ||
            (node.firstElementChild !== null && node.querySelector(DIFF_HOST_SELECTOR) !== null))
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const observer = new MutationObserver((records) => {
    if (hasRelevantMutation(records)) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan();

  return {
    setEngine: (next: TextGradientEngine | null): void => {
      engine = next;
      for (const r of roots.keys()) {
        if (engine) engine.observeRoot(r);
        else clearTextGradientMarks(r);
      }
    },
    setCss: (next: string): void => {
      css = next;
      for (const r of roots.keys()) applyCss(r);
    },
    dispose: (): void => {
      disposed = true;
      observer.disconnect();
      if (timer !== null) globalThis.clearTimeout(timer);
      timer = null;
      clearRetryTimer();
      pendingHosts.clear();
      for (const [r, style] of roots) {
        style?.remove();
        clearTextGradientMarks(r);
      }
      roots.clear();
    },
  };
}
