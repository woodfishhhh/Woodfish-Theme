/*
 * 回复正文彩虹：助手回复的正文用渐变色（background-clip: text），
 * 同时借助 CSS Custom Highlight API（::highlight(woodfish-rainbow-emoji)）
 * 让彩色 emoji 保持浏览器原生彩色字形，不拆字、不改动回复 DOM。
 * 宿主在 ctx.theme().reply 里给出当前主题特调的正文渐变（Woodfish 主题有手调的一套）。
 */
module.exports = function rainbowText(ctx) {
  const HIGHLIGHT_NAME = 'woodfish-rainbow-emoji';
  const BODY_BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th';
  const EXCLUDED_SELECTOR = 'a, code, pre, .katex, [data-code-block]';
  const SCROLL_SETTLE_MS = 220;
  const MUTATION_SETTLE_MS = 120;
  const STREAM_FLUSH_MS = 80;
  const VIEWPORT_MARGIN = 160;
  // Fast pre-filter covering 100% of Unicode RGI_Emoji while skipping plain ASCII & CJK prose.
  const MAYBE_EMOJI = /[\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\uD800-\uDFFF]/;
  const EMPTY_RANGES = Object.freeze([]);

  const selectors = ctx.selectors || {};
  const assistantSelector =
    typeof selectors.assistantMarkdown === 'string' ? selectors.assistantMarkdown.trim() : '';

  function compileEmojiRegex() {
    try {
      return new RegExp('\\p{RGI_Emoji}', 'vg');
    } catch {
      return null;
    }
  }

  const emojiRegex = compileEmojiRegex();
  const canHighlight = Boolean(
    assistantSelector &&
    typeof document !== 'undefined' &&
    typeof globalThis.CSS === 'object' &&
    globalThis.CSS &&
    globalThis.CSS.highlights &&
    typeof globalThis.Highlight === 'function' &&
    typeof document.createTreeWalker === 'function' &&
    typeof document.createRange === 'function' &&
    emojiRegex
  );

  function gradient() {
    const theme = ctx.theme();
    const p = ctx.params;
    if (p.colors === 'theme' && typeof theme.reply === 'string') return theme.reply;
    const stops = p.colors === 'rainbow' ? ctx.rainbow : theme.stops;
    const soft = stops.map(
      (color) => `color-mix(in oklab, ${color} ${p.strength}%, ${theme.foreground})`
    );
    return `linear-gradient(${p.angle}deg, ${soft.join(', ')})`;
  }

  function restyle() {
    const dotInlineCode = selectors.dotInlineCode
      ? `
${selectors.dotInlineCode} {
  background: color-mix(in srgb, var(--color-background-secondary-ghost-hover) 60%, var(--color-text) 6%);
  color: inherit;
  -webkit-text-fill-color: inherit;
}`
      : '';
    const emojiHighlightCss = canHighlight
      ? `
::highlight(${HIGHLIGHT_NAME}) {
  color: var(--woodfish-rainbow-text-emoji-color, currentColor);
  -webkit-text-fill-color: var(--woodfish-rainbow-text-emoji-color, currentColor);
}`
      : '';
    ctx.style(`
${selectors.bodyText} {
  background-image: var(--woodfish-rainbow-text-gradient, ${gradient()}) !important;
  background-clip: text !important;
  -webkit-background-clip: text !important;
  -webkit-text-fill-color: transparent !important;
}
${assistantSelector} :is(a, code, pre, .katex, [data-code-block]) {
  -webkit-text-fill-color: currentColor !important;
}
${assistantSelector} li {
  /* A marker outside the item is outside the painted text and would vanish with it. */
  list-style-position: inside;
}${dotInlineCode}${emojiHighlightCss}`);
  }

  ctx.onTheme(restyle);
  restyle();

  if (!canHighlight) {
    return { update: restyle };
  }

  const highlight = new Highlight();
  CSS.highlights.set(HIGHLIGHT_NAME, highlight);

  // Per-Text cache: unchanged text nodes perform 0 regex scans and 0 Range allocations.
  const textCache = new WeakMap();
  // Only Text nodes that currently contribute >= 1 Range to `highlight`, for O(k) lazy pruning.
  const trackedEmojiNodes = new Set();
  const observedContainers = new Set();
  const pendingBlocks = new Set();
  const pendingNodes = new Set();
  const cleanups = [];

  let disposed = false;
  let scrolling = false;
  let settleTimer = null;
  let deferredTimer = null;
  let streamTimer = null;
  let idleHandle = null;
  let idleIsRic = false;

  const scopeSelectors = [selectors.timeline, selectors.dotRoot].filter(
    (s) => typeof s === 'string' && s.trim().length > 0
  );
  const threadClickSelector = [selectors.threadRow, selectors.activeTab]
    .filter((s) => typeof s === 'string' && s.trim().length > 0)
    .join(', ');
  const sidebarProbeSelector = [selectors.threadRow, '[data-sidebar-navigation-root]']
    .filter((s) => typeof s === 'string' && s.trim().length > 0)
    .join(', ');

  function listen(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    if (typeof ctx.on === 'function') {
      ctx.on(target, type, handler, options);
      return;
    }
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  function queryAllSafe(selector) {
    if (!selector) return [];
    try {
      return document.querySelectorAll(selector);
    } catch {
      return [];
    }
  }

  function cancelIdle() {
    if (idleHandle === null) return;
    if (idleIsRic && typeof globalThis.cancelIdleCallback === 'function') {
      globalThis.cancelIdleCallback(idleHandle);
    } else {
      globalThis.clearTimeout(idleHandle);
    }
    idleHandle = null;
  }

  function cancelPendingWork() {
    if (deferredTimer !== null) {
      globalThis.clearTimeout(deferredTimer);
      deferredTimer = null;
    }
    if (streamTimer !== null) {
      globalThis.clearTimeout(streamTimer);
      streamTimer = null;
    }
    cancelIdle();
  }

  function cancelAllTimers() {
    cancelPendingWork();
    if (settleTimer !== null) {
      globalThis.clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function isElementVisible(element) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const vh =
      typeof window !== 'undefined'
        ? window.innerHeight || document.documentElement.clientHeight || 0
        : 0;
    const vw =
      typeof window !== 'undefined'
        ? window.innerWidth || document.documentElement.clientWidth || 0
        : 0;
    if (vh > 0 && (rect.bottom < -VIEWPORT_MARGIN || rect.top > vh + VIEWPORT_MARGIN)) {
      return false;
    }
    if (vw > 0 && (rect.right < -VIEWPORT_MARGIN || rect.left > vw + VIEWPORT_MARGIN)) {
      return false;
    }
    return true;
  }

  function clearNodeRanges(node, cached) {
    if (!cached || cached.ranges.length === 0) return;
    for (const range of cached.ranges) {
      highlight.delete(range);
    }
    trackedEmojiNodes.delete(node);
  }

  function syncTextNode(node, root) {
    const data = node.data;
    const cached = textCache.get(node);
    if (cached && cached.text === data) {
      return;
    }
    clearNodeRanges(node, cached);
    if (!data || !MAYBE_EMOJI.test(data)) {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES });
      return;
    }
    const parent = node.parentElement;
    if (!parent) {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES });
      return;
    }
    const block = parent.closest(BODY_BLOCK_SELECTOR);
    if (!block || (root && !root.contains(block))) {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES });
      return;
    }
    emojiRegex.lastIndex = 0;
    const ranges = [];
    let match;
    while ((match = emojiRegex.exec(data)) !== null) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      highlight.add(range);
      ranges.push(range);
    }
    if (ranges.length > 0) {
      trackedEmojiNodes.add(node);
      textCache.set(node, { text: data, ranges });
    } else {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES });
    }
  }

  const walkerFilter = {
    acceptNode(node) {
      if (node.nodeType === 1) {
        return node.matches(EXCLUDED_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  };

  function scanElement(element, root) {
    if (element.nodeType === 1 && element.matches(EXCLUDED_SELECTOR)) return;
    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      walkerFilter
    );
    let current = walker.nextNode();
    while (current) {
      syncTextNode(current, root);
      current = walker.nextNode();
    }
  }

  function pruneDisconnected() {
    for (const node of [...trackedEmojiNodes]) {
      if (!node.isConnected) {
        clearNodeRanges(node, textCache.get(node));
        textCache.delete(node);
      }
    }
  }

  function collectScopeContainers(roots) {
    const targets = new Set();
    for (const selector of scopeSelectors) {
      for (const el of queryAllSafe(selector)) {
        if (el !== document.body && el !== document.documentElement) {
          targets.add(el);
        }
      }
    }
    if (targets.size > 0) return targets;
    // Fallback when a host supplies no timeline selector: scope to reply parents (never body/sidebar).
    const list = roots || queryAllSafe(assistantSelector);
    for (const root of list) {
      const parent = root.parentElement;
      const safeParent =
        parent &&
        parent !== document.body &&
        parent !== document.documentElement &&
        (!sidebarProbeSelector || !parent.querySelector(sidebarProbeSelector));
      targets.add(safeParent ? parent : root);
    }
    return targets;
  }

  const containerObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          // Zero DOM inspection or ownership checks during active scrolling.
          if (disposed || scrolling) return;
          scheduleDeferredScan(MUTATION_SETTLE_MS);
        })
      : null;

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (disposed || scrolling) return;
          scheduleDeferredScan(SCROLL_SETTLE_MS);
        })
      : null;

  function syncObservers(roots) {
    if (!containerObserver && !resizeObserver) return;
    const next = collectScopeContainers(roots);
    let changed = false;
    for (const el of [...observedContainers]) {
      if (!el.isConnected || !next.has(el)) {
        observedContainers.delete(el);
        resizeObserver && resizeObserver.unobserve(el);
        changed = true;
      }
    }
    for (const el of next) {
      if (!observedContainers.has(el)) {
        observedContainers.add(el);
        resizeObserver && resizeObserver.observe(el);
        changed = true;
      }
    }
    if (changed && containerObserver) {
      containerObserver.disconnect();
      for (const el of observedContainers) {
        containerObserver.observe(el, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
    }
  }

  function runVisibleScan() {
    idleHandle = null;
    if (disposed || scrolling) return;
    pendingBlocks.clear();
    pendingNodes.clear();
    pruneDisconnected();
    const roots = queryAllSafe(assistantSelector);
    syncObservers(roots);
    for (const root of roots) {
      if (!isElementVisible(root)) continue;
      scanElement(root, root);
    }
  }

  function scheduleIdleScan() {
    if (disposed || scrolling || idleHandle !== null) return;
    if (typeof globalThis.requestIdleCallback === 'function') {
      idleIsRic = true;
      idleHandle = globalThis.requestIdleCallback(runVisibleScan, { timeout: 300 });
    } else {
      idleIsRic = false;
      idleHandle = globalThis.setTimeout(runVisibleScan, 16);
    }
  }

  function scheduleDeferredScan(delay) {
    if (disposed || scrolling || deferredTimer !== null) return;
    deferredTimer = globalThis.setTimeout(() => {
      deferredTimer = null;
      if (!disposed && !scrolling) {
        scheduleIdleScan();
      }
    }, delay);
  }

  function flushStream() {
    streamTimer = null;
    if (disposed || scrolling) return;
    if (observedContainers.size === 0) {
      syncObservers();
    }
    const blocks = [...pendingBlocks];
    const nodes = [...pendingNodes];
    pendingBlocks.clear();
    pendingNodes.clear();
    for (const block of blocks) {
      if (!block.isConnected || block.closest(EXCLUDED_SELECTOR)) continue;
      const root = block.closest(assistantSelector);
      if (!root) continue;
      scanElement(block, root);
    }
    for (const node of nodes) {
      if (!node.isConnected) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest(EXCLUDED_SELECTOR)) continue;
      const root = parent.closest(assistantSelector);
      if (!root) continue;
      syncTextNode(node, root);
    }
  }

  function scheduleStreamFlush() {
    if (disposed || scrolling || streamTimer !== null) return;
    streamTimer = globalThis.setTimeout(flushStream, STREAM_FLUSH_MS);
  }

  function onScrollSettled() {
    settleTimer = null;
    if (disposed) return;
    scrolling = false;
    scheduleIdleScan();
  }

  function onScroll() {
    if (disposed) return;
    scrolling = true;
    cancelPendingWork();
    if (settleTimer !== null) {
      globalThis.clearTimeout(settleTimer);
    }
    settleTimer = globalThis.setTimeout(onScrollSettled, SCROLL_SETTLE_MS);
  }

  function onNavigation() {
    if (disposed || scrolling) return;
    scheduleDeferredScan(SCROLL_SETTLE_MS);
  }

  function onThreadClick(event) {
    if (disposed || scrolling || !threadClickSelector) return;
    const target = event.target;
    if (target && target.nodeType === 1 && target.closest(threadClickSelector)) {
      scheduleDeferredScan(SCROLL_SETTLE_MS);
    }
  }

  listen(document, 'scroll', onScroll, { capture: true, passive: true });
  if (typeof window !== 'undefined') {
    listen(window, 'resize', onScroll, { passive: true });
    listen(window, 'popstate', onNavigation, { passive: true });
  }
  if (threadClickSelector) {
    listen(document, 'click', onThreadClick, { capture: true, passive: true });
  }

  if (typeof ctx.onInsert === 'function') {
    ctx.onInsert((event) => {
      if (disposed || scrolling || !event || event.source !== 'ai') return;
      if (event.block && event.block.nodeType === 1) {
        pendingBlocks.add(event.block);
      } else if (event.node && event.node.nodeType === 3) {
        pendingNodes.add(event.node);
      } else {
        return;
      }
      scheduleStreamFlush();
    });
  }

  if (typeof ctx.onStreamEnd === 'function') {
    ctx.onStreamEnd(() => {
      if (!disposed && !scrolling) {
        scheduleIdleScan();
      }
    });
  }

  scheduleIdleScan();

  return {
    update: restyle,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAllTimers();
      if (containerObserver) containerObserver.disconnect();
      if (resizeObserver) resizeObserver.disconnect();
      observedContainers.clear();
      for (const cleanup of cleanups.splice(0)) {
        try {
          cleanup();
        } catch {
          // Keep disposing.
        }
      }
      pendingBlocks.clear();
      pendingNodes.clear();
      trackedEmojiNodes.clear();
      highlight.clear();
      if (CSS.highlights.get(HIGHLIGHT_NAME) === highlight) {
        CSS.highlights.delete(HIGHLIGHT_NAME);
      }
    },
  };
};
