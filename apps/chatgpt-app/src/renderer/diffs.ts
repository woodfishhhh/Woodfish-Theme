import { clearTextGradientMarks, TextGradientEngine } from '@woodfish/renderer-runtime';
import { PaletteTokenRole, WoodfishPalette, parseCssColor } from '@woodfish/theme-core';
import { CODEX_SELECTORS, selectorOf } from '../selectors';

/** Attribute on the `<style>` Woodfish mounts inside each diff viewer. */
export const DIFF_STYLE_ATTRIBUTE = 'data-woodfish-codex-diff';

/**
 * Syntax-colored spans inside a diff line: the viewer (Shiki) puts each token's color in
 * an inline style.
 */
export const DIFF_TOKEN_SELECTOR = '[data-diff] [data-line] span[style*="color"]';

/** Wrappers around several tokens (word highlights) keep their background unclipped. */
export function isDiffToken(token: HTMLElement): boolean {
  return token.firstElementChild === null;
}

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
const CUSTOM_ELEMENT_TAG = /^[a-z][a-z0-9._-]*-[a-z0-9._-]*$/;
const DIFF_CUSTOM_ELEMENTS: readonly string[] = CODEX_SELECTORS.diff.selectors.filter((selector) =>
  CUSTOM_ELEMENT_TAG.test(selector)
);

/**
 * Token colors of the code themes Codex renders diffs with (its "code theme" setting),
 * by palette role, so a Woodfish palette recolors diffs like code blocks. Measured in
 * Codex (see docs/hosts/chatgpt-app.md); no color means different roles in two themes. Colors
 * not listed keep their own hue and still get the gradient.
 */
const DIFF_THEME_ROLES: Readonly<Record<string, PaletteTokenRole | 'text'>> = {
  // Codex's default dark code theme ("ChatGPT")
  '#F67576': 'keyword',
  '#B06DFF': 'type',
  '#FA994C': 'variable',
  '#6DCBF4': 'number',
  '#85DF7B': 'string',
  // Comments and punctuation share this gray; the comment color keeps both quiet.
  '#999999': 'comment',
  '#FCFCFC': 'text',
  // VS Code Light+ ("vscode-plus")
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
  // VS Code Dark+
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

function toHex(cssColor: string): string | null {
  const color = parseCssColor(cssColor);
  if (!color) {
    return null;
  }
  const channel = (value: number): string =>
    Math.round(value).toString(16).padStart(2, '0').toUpperCase();
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

/** The palette color for a diff token's inline color, or the color itself if unknown. */
export function mapDiffColor(cssColor: string, palette: WoodfishPalette | null): string {
  if (!palette) {
    return cssColor;
  }
  const hex = toHex(cssColor);
  const role = hex ? DIFF_THEME_ROLES[hex] : undefined;
  if (!role) {
    return cssColor;
  }
  return role === 'text' ? palette.ui.fg : palette.tokens[role];
}

export interface DiffDecorator {
  /** Paints the diffs with this engine (or stops painting them with `null`). */
  setEngine: (engine: TextGradientEngine | null) => void;
  /** Replaces the stylesheet mounted in every diff viewer; empty removes it. */
  setCss: (css: string) => void;
  dispose: () => void;
}

/**
 * Finds Codex's diff viewers (custom elements with an open shadow root), mounts the diff
 * stylesheet inside each one and hands their shadow roots to the gradient engine.
 */
export function startDiffDecorator(
  nodeAttributes: Readonly<Record<string, string>> = {}
): DiffDecorator {
  const roots = new Map<ShadowRoot, HTMLStyleElement | null>();
  /** Connected diff hosts waiting for lazy `shadowRoot` attachment -> retry attempt count. */
  const pendingHosts = new Map<Element, number>();
  const watchedDefinitions = new Set<string>();
  let engine: TextGradientEngine | null = null;
  let css = '';
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let retryTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let retryDelay: number | null = null;
  let disposed = false;

  function applyCss(root: ShadowRoot): void {
    let style = roots.get(root) ?? null;
    if (!css) {
      style?.remove();
      roots.set(root, null);
      return;
    }
    if (!style || !style.isConnected) {
      style = document.createElement('style');
      style.setAttribute(DIFF_STYLE_ATTRIBUTE, 'true');
      for (const [name, value] of Object.entries(nodeAttributes)) {
        style.setAttribute(name, value);
      }
      root.append(style);
      roots.set(root, style);
    }
    if (style.textContent !== css) {
      style.textContent = css;
    }
  }

  function attachRoot(root: ShadowRoot): void {
    if (roots.has(root)) {
      return;
    }
    roots.set(root, null);
    applyCss(root);
    engine?.observeRoot(root);
  }

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      globalThis.clearTimeout(retryTimer);
      retryTimer = null;
      retryDelay = null;
    }
  }

  function schedulePending(): void {
    if (disposed || pendingHosts.size === 0) {
      clearRetryTimer();
      return;
    }
    let minAttempt = PENDING_RETRY_DELAYS_MS.length;
    for (const attempt of pendingHosts.values()) {
      if (attempt < minAttempt) {
        minAttempt = attempt;
      }
    }
    if (minAttempt >= PENDING_RETRY_DELAYS_MS.length) {
      pendingHosts.clear();
      clearRetryTimer();
      return;
    }
    const nextDelay = PENDING_RETRY_DELAYS_MS[minAttempt];
    if (retryTimer !== null && retryDelay !== null && retryDelay <= nextDelay) {
      return;
    }
    clearRetryTimer();
    retryDelay = nextDelay;
    retryTimer = globalThis.setTimeout(checkPending, nextDelay);
  }

  function checkPending(): void {
    retryTimer = null;
    retryDelay = null;
    if (disposed) {
      return;
    }
    for (const [host, attempt] of [...pendingHosts]) {
      if (!host.isConnected) {
        pendingHosts.delete(host);
        continue;
      }
      const root = host.shadowRoot;
      if (root) {
        pendingHosts.delete(host);
        attachRoot(root);
        continue;
      }
      const nextAttempt = attempt + 1;
      if (nextAttempt >= PENDING_RETRY_DELAYS_MS.length) {
        pendingHosts.delete(host);
      } else {
        pendingHosts.set(host, nextAttempt);
      }
    }
    schedulePending();
  }

  function watchDefinitions(): void {
    if (
      disposed ||
      typeof customElements === 'undefined' ||
      typeof customElements.whenDefined !== 'function'
    ) {
      return;
    }
    for (const tag of DIFF_CUSTOM_ELEMENTS) {
      if (watchedDefinitions.has(tag)) {
        continue;
      }
      if (typeof customElements.get === 'function' && customElements.get(tag) !== undefined) {
        watchedDefinitions.add(tag);
        continue;
      }
      watchedDefinitions.add(tag);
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
  }

  function trackPending(host: Element): void {
    if (!host.isConnected) {
      pendingHosts.delete(host);
      return;
    }
    if (pendingHosts.has(host) || pendingHosts.size >= MAX_PENDING_HOSTS) {
      return;
    }
    pendingHosts.set(host, 0);
  }

  function scan(): void {
    timer = null;
    if (disposed) {
      return;
    }
    for (const root of roots.keys()) {
      if (!root.isConnected) {
        roots.delete(root);
      }
    }
    for (const host of pendingHosts.keys()) {
      if (!host.isConnected) {
        pendingHosts.delete(host);
      }
    }
    for (const host of document.querySelectorAll(DIFF_HOST_SELECTOR)) {
      const root = host.shadowRoot;
      if (root) {
        pendingHosts.delete(host);
        attachRoot(root);
      } else {
        trackPending(host);
      }
    }
    if (pendingHosts.size > 0) {
      watchDefinitions();
    }
    schedulePending();
  }

  function schedule(): void {
    if (timer === null && !disposed) {
      timer = globalThis.setTimeout(scan, SCAN_DELAY_MS);
    }
  }

  function hasRelevantMutation(records: readonly MutationRecord[]): boolean {
    for (const root of roots.keys()) {
      if (!root.isConnected) {
        return true;
      }
    }
    for (const record of records) {
      if (record.addedNodes.length === 0) {
        continue;
      }
      if (record.target instanceof Element && record.target.closest(IGNORED_DIFF_CONTAINERS)) {
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) {
          continue;
        }
        if (
          node.matches(DIFF_HOST_SELECTOR) ||
          (node.firstElementChild !== null && node.querySelector(DIFF_HOST_SELECTOR) !== null)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  const observer = new MutationObserver((records) => {
    if (hasRelevantMutation(records)) {
      schedule();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan();

  return {
    setEngine: (next: TextGradientEngine | null): void => {
      engine = next;
      for (const root of roots.keys()) {
        if (engine) {
          engine.observeRoot(root);
        } else {
          clearTextGradientMarks(root);
        }
      }
    },
    setCss: (next: string): void => {
      css = next;
      for (const root of roots.keys()) {
        applyCss(root);
      }
    },
    dispose: (): void => {
      disposed = true;
      observer.disconnect();
      if (timer !== null) {
        globalThis.clearTimeout(timer);
        timer = null;
      }
      clearRetryTimer();
      pendingHosts.clear();
      for (const [root, style] of roots) {
        style?.remove();
        clearTextGradientMarks(root);
      }
      roots.clear();
    },
  };
}
