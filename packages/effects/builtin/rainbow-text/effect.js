/*
 * 回复正文彩虹：助手回复的正文用渐变色（background-clip: text），
 * 同时借助 CSS Custom Highlight API（::highlight(woodfish-rainbow-emoji)）
 * 让彩色 emoji 保持浏览器原生彩色字形，不拆字、不改动回复 DOM。
 * 宿主在 ctx.theme().reply 里给出当前主题特调的正文渐变（Woodfish 主题有手调的一套）。
 */
module.exports = function rainbowText(ctx) {
  const HIGHLIGHT_NAME = 'woodfish-rainbow-emoji';
  const BODY_BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th';
  const BASE_EXCLUDED_SELECTORS = [
    'a',
    'code',
    'pre',
    '.katex',
    '[data-code-block]',
    '[data-markdown-copy="inline-code"]',
  ];
  const SCROLL_SETTLE_MS = 220;
  const MUTATION_SETTLE_MS = 120;
  const STREAM_FLUSH_MS = 80;
  const STREAM_DEFER_SCAN_MS = 400;
  const STREAM_ACTIVE_MS = 1500;
  const USER_SCROLL_INTENT_MS = 350;
  const CONTAINER_PROBE_MS = 350;
  const CLICK_PROBE_MS = 180;
  const NAV_FOLLOWUP_DELAYS = [220, 550, 1000];
  const VIEWPORT_MARGIN = 160;
  // Fast pre-filter covering 100% of Unicode RGI_Emoji while skipping plain ASCII & CJK prose.
  const MAYBE_EMOJI = /[\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\uD800-\uDFFF]/;
  const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);
  const EMPTY_RANGES = Object.freeze([]);

  const selectors = ctx.selectors || {};
  const assistantSelector =
    typeof selectors.assistantMarkdown === 'string' ? selectors.assistantMarkdown.trim() : '';
  const extraExcluded =
    typeof selectors.dotInlineCode === 'string' && selectors.dotInlineCode.trim()
      ? [selectors.dotInlineCode.trim()]
      : [];
  const EXCLUDED_SELECTOR = [...BASE_EXCLUDED_SELECTORS, ...extraExcluded].join(', ');

  function compileEmojiRegex() {
    try {
      return new RegExp('\\p{RGI_Emoji}', 'vg');
    } catch {
      return null;
    }
  }

  const emojiRegex = compileEmojiRegex();
  const hasStaticRange = typeof globalThis.StaticRange === 'function';
  const canCreateRange =
    hasStaticRange ||
    (typeof document !== 'undefined' && typeof document.createRange === 'function');
  const canHighlight = Boolean(
    assistantSelector &&
    typeof document !== 'undefined' &&
    typeof globalThis.CSS === 'object' &&
    globalThis.CSS &&
    globalThis.CSS.highlights &&
    typeof globalThis.CSS.highlights.set === 'function' &&
    typeof globalThis.Highlight === 'function' &&
    typeof document.createTreeWalker === 'function' &&
    canCreateRange &&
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
  // Only Text nodes that currently contribute >= 1 Range to `highlight`, for O(k) pruning.
  const trackedEmojiNodes = new Set();
  const observedContainers = new Set();
  const pendingBlocks = new Set();
  const pendingNodes = new Set();
  const navCheckTimers = new Set();
  const cleanups = [];

  let disposed = false;
  let scrolling = false;
  let userScrollSession = false;
  let pointerDragging = false;
  let pendingResync = false;
  let userScrollIntentUntil = 0;
  let streamActiveUntil = 0;
  let settleTimer = null;
  let deferredTimer = null;
  let deferredDueAt = 0;
  let streamTimer = null;
  let probeTimer = null;
  let clickProbeTimer = null;
  let idleHandle = null;
  let idleIsRic = false;

  function stripSelectedAttr(selector) {
    if (typeof selector !== 'string') return '';
    return selector.replace(/\[aria-selected=(?:"true"|'true'|true)\]/gi, '').trim();
  }

  const scopeSelectors = [selectors.timeline, selectors.dotRoot].filter(
    (s) => typeof s === 'string' && s.trim().length > 0
  );
  const threadClickSelector = [
    selectors.threadRow,
    stripSelectedAttr(selectors.activeTab),
    '[role="tab"]',
  ]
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

  function hookHistoryMethod(name, callback) {
    if (typeof window === 'undefined' || !window.history) return;
    const hist = window.history;
    const original = hist[name];
    if (typeof original !== 'function') return;
    const wrapped = function (...args) {
      const result = original.apply(this, args);
      if (!disposed) callback();
      return result;
    };
    try {
      hist[name] = wrapped;
      cleanups.push(() => {
        if (hist[name] === wrapped) {
          hist[name] = original;
        }
      });
    } catch {
      // Ignore read-only history objects.
    }
  }

  function queryAllSafe(selector) {
    if (!selector) return [];
    try {
      return document.querySelectorAll(selector);
    } catch {
      return [];
    }
  }

  function matchesSafe(element, selector) {
    if (!element || !selector || typeof element.matches !== 'function') return false;
    try {
      return element.matches(selector);
    } catch {
      return false;
    }
  }

  function closestSafe(element, selector) {
    if (!element || !selector || typeof element.closest !== 'function') return null;
    try {
      return element.closest(selector);
    } catch {
      return null;
    }
  }

  function elementFromEventTarget(rawTarget) {
    if (!rawTarget) return null;
    if (rawTarget.nodeType === 1) return rawTarget;
    if (rawTarget.nodeType === 3) return rawTarget.parentElement || null;
    return null;
  }

  function isEditableElement(element) {
    if (!element) return false;
    const tag = element.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (element.isContentEditable) return true;
    return Boolean(closestSafe(element, '[contenteditable="true"], [contenteditable=""]'));
  }

  function hasUserScrollIntent() {
    return pointerDragging || Date.now() <= userScrollIntentUntil;
  }

  function isStreamActive() {
    return streamActiveUntil > 0 && Date.now() <= streamActiveUntil;
  }

  function isVisibleDocument() {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden';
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

  function cancelDeferredScan() {
    if (deferredTimer !== null) {
      globalThis.clearTimeout(deferredTimer);
      deferredTimer = null;
    }
    deferredDueAt = 0;
  }

  function cancelClickProbe() {
    if (clickProbeTimer !== null) {
      globalThis.clearTimeout(clickProbeTimer);
      clickProbeTimer = null;
    }
  }

  function cancelNavChecks() {
    for (const timer of navCheckTimers) {
      globalThis.clearTimeout(timer);
    }
    navCheckTimers.clear();
  }

  function stopContainerProbe() {
    if (probeTimer !== null) {
      globalThis.clearInterval(probeTimer);
      probeTimer = null;
    }
  }

  function cancelPendingWork(includeStream = true) {
    cancelDeferredScan();
    cancelClickProbe();
    if (includeStream && streamTimer !== null) {
      globalThis.clearTimeout(streamTimer);
      streamTimer = null;
    }
    cancelIdle();
  }

  function cancelAllTimers() {
    cancelPendingWork(true);
    cancelNavChecks();
    stopContainerProbe();
    if (settleTimer !== null) {
      globalThis.clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function getViewportSize() {
    const vh =
      typeof window !== 'undefined'
        ? window.innerHeight || document.documentElement.clientHeight || 0
        : 0;
    const vw =
      typeof window !== 'undefined'
        ? window.innerWidth || document.documentElement.clientWidth || 0
        : 0;
    return { vh, vw };
  }

  function getCachedRect(element, rectCache) {
    if (!rectCache) return element.getBoundingClientRect();
    let rect = rectCache.get(element);
    if (!rect) {
      rect = element.getBoundingClientRect();
      rectCache.set(element, rect);
    }
    return rect;
  }

  function isRectWithinMargin(rect, vh, vw, marginY, marginX) {
    if (rect.width === 0 && rect.height === 0) return false;
    if (vh > 0 && (rect.bottom < -marginY || rect.top > vh + marginY)) {
      return false;
    }
    if (vw > 0 && (rect.right < -marginX || rect.left > vw + marginX)) {
      return false;
    }
    return true;
  }

  function createEmojiRange(node, startOffset, endOffset) {
    if (hasStaticRange) {
      return new globalThis.StaticRange({
        startContainer: node,
        startOffset,
        endContainer: node,
        endOffset,
      });
    }
    const range = document.createRange();
    range.setStart(node, startOffset);
    range.setEnd(node, endOffset);
    return range;
  }

  function isValidCachedRanges(node, data, ranges) {
    for (let i = 0; i < ranges.length; i += 1) {
      const range = ranges[i];
      if (
        range.collapsed ||
        range.startContainer !== node ||
        range.endContainer !== node ||
        range.startOffset < 0 ||
        range.endOffset <= range.startOffset ||
        range.endOffset > data.length
      ) {
        return false;
      }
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
    if (cached && cached.text === data && isValidCachedRanges(node, data, cached.ranges)) {
      if (root && cached.root !== root) {
        cached.root = root;
      }
      return;
    }
    clearNodeRanges(node, cached);
    if (!data || !MAYBE_EMOJI.test(data)) {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES, root: root || null });
      return;
    }
    const parent = node.parentElement;
    if (!parent) {
      textCache.delete(node);
      return;
    }
    const block = closestSafe(parent, BODY_BLOCK_SELECTOR);
    if (!block || (root && !root.contains(block))) {
      // Do not cache EMPTY_RANGES before the text node is wrapped inside a valid body block.
      textCache.delete(node);
      return;
    }
    emojiRegex.lastIndex = 0;
    const ranges = [];
    let match;
    while ((match = emojiRegex.exec(data)) !== null) {
      const range = createEmojiRange(node, match.index, match.index + match[0].length);
      highlight.add(range);
      ranges.push(range);
    }
    if (ranges.length > 0) {
      trackedEmojiNodes.add(node);
      textCache.set(node, { text: data, ranges, root: root || null });
    } else {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES, root: root || null });
    }
  }

  const walkerFilter = {
    acceptNode(node) {
      if (node.nodeType === 1) {
        return matchesSafe(node, EXCLUDED_SELECTOR)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  };

  function isOutOfScanWindow(element, rectCache, vh, vw) {
    const rect = getCachedRect(element, rectCache);
    if (rect.width === 0 && rect.height === 0) return false;
    return !isRectWithinMargin(rect, vh, vw, VIEWPORT_MARGIN, VIEWPORT_MARGIN);
  }

  function scanElement(element, root, clipRectCache, vh, vw) {
    if (element.nodeType === 1 && matchesSafe(element, EXCLUDED_SELECTOR)) return;
    const filter = clipRectCache
      ? {
          acceptNode(node) {
            if (node.nodeType === 1) {
              if (matchesSafe(node, EXCLUDED_SELECTOR)) return NodeFilter.FILTER_REJECT;
              if (
                matchesSafe(node, BODY_BLOCK_SELECTOR) &&
                isOutOfScanWindow(node, clipRectCache, vh, vw)
              ) {
                return NodeFilter.FILTER_REJECT;
              }
              return NodeFilter.FILTER_SKIP;
            }
            return NodeFilter.FILTER_ACCEPT;
          },
        }
      : walkerFilter;
    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      filter
    );
    let current = walker.nextNode();
    while (current) {
      if (clipRectCache) {
        const parent = current.parentElement;
        if (parent && isOutOfScanWindow(parent, clipRectCache, vh, vw)) {
          current = walker.nextNode();
          continue;
        }
      }
      syncTextNode(current, root);
      current = walker.nextNode();
    }
  }

  function pruneStaleNodes(rectCache, vh, vw, pruneMarginY, pruneMarginX) {
    for (const node of trackedEmojiNodes) {
      const cached = textCache.get(node);
      if (!node.isConnected) {
        clearNodeRanges(node, cached);
        textCache.delete(node);
        continue;
      }
      const parent = node.parentElement;
      if (!parent) {
        clearNodeRanges(node, cached);
        textCache.delete(node);
        continue;
      }
      const root =
        cached && cached.root && cached.root.isConnected
          ? cached.root
          : closestSafe(parent, assistantSelector);
      if (!root || !root.isConnected) {
        clearNodeRanges(node, cached);
        textCache.delete(node);
        continue;
      }
      const rootRect = getCachedRect(root, rectCache);
      if (!isRectWithinMargin(rootRect, vh, vw, pruneMarginY, pruneMarginX)) {
        clearNodeRanges(node, cached);
        textCache.delete(node);
        continue;
      }
      // For a single very tall reply spanning multiple viewports, also prune far-off paragraphs.
      if (vh > 0 && rootRect.height > pruneMarginY) {
        const parentRect = getCachedRect(parent, rectCache);
        if (
          (parentRect.width > 0 || parentRect.height > 0) &&
          !isRectWithinMargin(parentRect, vh, vw, pruneMarginY, pruneMarginX)
        ) {
          clearNodeRanges(node, cached);
          textCache.delete(node);
        }
      }
    }
  }

  function hasDisconnectedContainer() {
    for (const el of observedContainers) {
      if (!el.isConnected) return true;
    }
    return false;
  }

  function needsContainerDiscovery() {
    return observedContainers.size === 0 || hasDisconnectedContainer();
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

  function containersEqual(next) {
    if (next.size !== observedContainers.size) return false;
    for (const el of next) {
      if (!observedContainers.has(el)) return false;
    }
    return true;
  }

  const containerObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          // Zero DOM inspection or ownership checks during active scrolling.
          if (disposed || scrolling) return;
          if (isStreamActive()) {
            scheduleDeferredScan(STREAM_DEFER_SCAN_MS);
            return;
          }
          scheduleDeferredScan(MUTATION_SETTLE_MS);
        })
      : null;

  const containerSizes = new WeakMap();

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          if (disposed || scrolling) return;
          let sizeChanged = false;
          for (const entry of entries) {
            const rect = entry.contentRect;
            const w = Math.round(rect.width);
            const h = Math.round(rect.height);
            const prev = containerSizes.get(entry.target);
            containerSizes.set(entry.target, { w, h });
            if (prev && (prev.w !== w || prev.h !== h)) {
              sizeChanged = true;
            }
          }
          if (sizeChanged) {
            scheduleDeferredScan(SCROLL_SETTLE_MS);
          }
        })
      : null;

  function startContainerProbe() {
    if (disposed || probeTimer !== null) return;
    probeTimer = globalThis.setInterval(() => {
      if (disposed) {
        stopContainerProbe();
        return;
      }
      if (scrolling || !isVisibleDocument()) return;
      if (!needsContainerDiscovery()) {
        stopContainerProbe();
        return;
      }
      const next = collectScopeContainers();
      if (next.size === 0) return;
      syncObservers(undefined, next);
      if (!needsContainerDiscovery()) {
        stopContainerProbe();
        scheduleIdleScan();
      }
    }, CONTAINER_PROBE_MS);
  }

  function syncObservers(roots, precollected) {
    if (!containerObserver && !resizeObserver) return false;
    const next = precollected || collectScopeContainers(roots);
    let changed = false;
    for (const el of observedContainers) {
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
    if (needsContainerDiscovery()) {
      startContainerProbe();
    } else {
      stopContainerProbe();
    }
    return changed;
  }

  function runVisibleScan() {
    idleHandle = null;
    if (disposed || scrolling) return;
    pendingBlocks.clear();
    pendingNodes.clear();
    const rectCache = new Map();
    const { vh, vw } = getViewportSize();
    const pruneMarginY = vh > 0 ? Math.max(vh * 2, VIEWPORT_MARGIN * 2) : 0;
    const pruneMarginX = vw > 0 ? Math.max(vw * 2, VIEWPORT_MARGIN * 2) : 0;
    pruneStaleNodes(rectCache, vh, vw, pruneMarginY, pruneMarginX);
    const roots = queryAllSafe(assistantSelector);
    syncObservers(roots);
    for (const root of roots) {
      const rootRect = getCachedRect(root, rectCache);
      if (!isRectWithinMargin(rootRect, vh, vw, VIEWPORT_MARGIN, VIEWPORT_MARGIN)) continue;
      const clipToViewport = vh > 0 && rootRect.height > pruneMarginY;
      scanElement(root, root, clipToViewport ? rectCache : null, vh, vw);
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
    if (disposed) return;
    if (scrolling) {
      pendingResync = true;
      return;
    }
    const dueAt = Date.now() + delay;
    if (deferredTimer !== null) {
      if (dueAt <= deferredDueAt) return;
      globalThis.clearTimeout(deferredTimer);
      deferredTimer = null;
    }
    deferredDueAt = dueAt;
    deferredTimer = globalThis.setTimeout(() => {
      deferredTimer = null;
      deferredDueAt = 0;
      if (!disposed && !scrolling) {
        scheduleIdleScan();
      }
    }, delay);
  }

  function checkContainerSwap() {
    if (disposed || scrolling) return;
    const next = collectScopeContainers();
    if (needsContainerDiscovery() || !containersEqual(next)) {
      syncObservers(undefined, next);
      if (!needsContainerDiscovery()) {
        scheduleIdleScan();
      }
    }
  }

  function scheduleNavigationResync() {
    if (disposed) return;
    if (scrolling) {
      pendingResync = true;
      return;
    }
    scheduleDeferredScan(SCROLL_SETTLE_MS);
    cancelNavChecks();
    for (const delay of NAV_FOLLOWUP_DELAYS) {
      const timer = globalThis.setTimeout(() => {
        navCheckTimers.delete(timer);
        if (disposed) return;
        if (scrolling) {
          pendingResync = true;
          return;
        }
        checkContainerSwap();
      }, delay);
      navCheckTimers.add(timer);
    }
  }

  function scheduleClickContainerCheck() {
    if (disposed || scrolling) return;
    cancelClickProbe();
    clickProbeTimer = globalThis.setTimeout(() => {
      clickProbeTimer = null;
      checkContainerSwap();
    }, CLICK_PROBE_MS);
  }

  function flushStream() {
    streamTimer = null;
    if (disposed || scrolling) return;
    if (needsContainerDiscovery()) {
      syncObservers();
    }
    const blocks = [...pendingBlocks];
    const nodes = [...pendingNodes];
    pendingBlocks.clear();
    pendingNodes.clear();
    for (const block of blocks) {
      if (!block.isConnected || closestSafe(block, EXCLUDED_SELECTOR)) continue;
      const root = closestSafe(block, assistantSelector);
      if (!root) continue;
      scanElement(block, root);
    }
    for (const node of nodes) {
      if (!node.isConnected) continue;
      const parent = node.parentElement;
      if (!parent || closestSafe(parent, EXCLUDED_SELECTOR)) continue;
      const root = closestSafe(parent, assistantSelector);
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
    userScrollSession = false;
    if (pendingResync) {
      pendingResync = false;
      syncObservers();
      scheduleNavigationResync();
    }
    scheduleIdleScan();
  }

  function markUserScrollIntent() {
    if (disposed) return;
    userScrollIntentUntil = Date.now() + USER_SCROLL_INTENT_MS;
  }

  function onPointerDown() {
    if (disposed) return;
    pointerDragging = true;
  }

  function onPointerEnd() {
    pointerDragging = false;
  }

  function onKeyDown(event) {
    if (disposed || !event) return;
    const key = event.key;
    if (scrolling) {
      if (SCROLL_KEYS.has(key)) {
        markUserScrollIntent();
      } else if (key === 'Enter') {
        pendingResync = true;
      }
      return;
    }
    const target = elementFromEventTarget(event.target);
    if (SCROLL_KEYS.has(key) && !isEditableElement(target)) {
      markUserScrollIntent();
    }
    if ((key === 'Enter' || key === ' ') && target && closestSafe(target, threadClickSelector)) {
      scheduleNavigationResync();
    }
  }

  function onScroll() {
    if (disposed) return;
    const userInitiated = userScrollSession || hasUserScrollIntent();
    if (!userInitiated && isStreamActive()) {
      // Programmatic auto-scroll during AI streaming: keep incremental flushStream alive,
      // and only suppress full-page scans while scrolling continues.
      cancelPendingWork(false);
      return;
    }
    if (userInitiated) {
      userScrollSession = true;
    }
    scrolling = true;
    cancelPendingWork(true);
    if (settleTimer !== null) {
      globalThis.clearTimeout(settleTimer);
    }
    settleTimer = globalThis.setTimeout(onScrollSettled, SCROLL_SETTLE_MS);
  }

  function onResize() {
    if (disposed) return;
    scrolling = true;
    cancelPendingWork(true);
    if (settleTimer !== null) {
      globalThis.clearTimeout(settleTimer);
    }
    settleTimer = globalThis.setTimeout(onScrollSettled, SCROLL_SETTLE_MS);
  }

  function onNavigation() {
    scheduleNavigationResync();
  }

  function onDocumentClick(event) {
    if (disposed) return;
    if (scrolling) {
      pendingResync = true;
      return;
    }
    const target = elementFromEventTarget(event && event.target);
    if (!target) return;
    if (threadClickSelector && closestSafe(target, threadClickSelector)) {
      scheduleNavigationResync();
      return;
    }
    scheduleClickContainerCheck();
  }

  function onVisibilityChange() {
    if (disposed) return;
    if (!isVisibleDocument()) {
      pointerDragging = false;
      userScrollIntentUntil = 0;
      return;
    }
    if (needsContainerDiscovery()) {
      startContainerProbe();
      if (!scrolling) {
        scheduleIdleScan();
      }
    } else if (pendingResync && !scrolling) {
      pendingResync = false;
      scheduleIdleScan();
    }
  }

  listen(document, 'wheel', markUserScrollIntent, { capture: true, passive: true });
  listen(document, 'touchstart', markUserScrollIntent, { capture: true, passive: true });
  listen(document, 'touchmove', markUserScrollIntent, { capture: true, passive: true });
  listen(document, 'pointerdown', onPointerDown, { capture: true, passive: true });
  listen(document, 'keydown', onKeyDown, { capture: true, passive: true });
  listen(document, 'scroll', onScroll, { capture: true, passive: true });
  listen(document, 'click', onDocumentClick, { capture: true, passive: true });
  listen(document, 'visibilitychange', onVisibilityChange, { passive: true });
  if (typeof window !== 'undefined') {
    listen(window, 'pointerup', onPointerEnd, { passive: true });
    listen(window, 'pointercancel', onPointerEnd, { passive: true });
    listen(window, 'blur', onPointerEnd, { passive: true });
    listen(window, 'resize', onResize, { passive: true });
    listen(window, 'popstate', onNavigation, { passive: true });
    hookHistoryMethod('pushState', onNavigation);
    hookHistoryMethod('replaceState', onNavigation);
  }

  if (typeof ctx.onInsert === 'function') {
    ctx.onInsert((event) => {
      if (disposed || !event || event.source !== 'ai') return;
      if (userScrollSession || hasUserScrollIntent()) return;
      streamActiveUntil = Date.now() + STREAM_ACTIVE_MS;
      // If a programmatic auto-scroll fired just before the first onInsert arrived,
      // recover immediately so streaming emoji stays colored.
      if (scrolling && !userScrollSession) {
        scrolling = false;
        if (settleTimer !== null) {
          globalThis.clearTimeout(settleTimer);
          settleTimer = null;
        }
      }
      if (event.block && event.block.nodeType === 1) {
        pendingBlocks.add(event.block);
      } else if (event.node && event.node.nodeType === 3) {
        pendingNodes.add(event.node);
      } else {
        return;
      }
      cancelDeferredScan();
      scheduleStreamFlush();
    });
  }

  if (typeof ctx.onStreamEnd === 'function') {
    ctx.onStreamEnd(() => {
      streamActiveUntil = 0;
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
      if (
        typeof CSS.highlights.get === 'function' &&
        typeof CSS.highlights.delete === 'function' &&
        CSS.highlights.get(HIGHLIGHT_NAME) === highlight
      ) {
        CSS.highlights.delete(HIGHLIGHT_NAME);
      }
    },
  };
};
