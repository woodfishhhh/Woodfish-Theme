/*
 * 回复正文彩虹：助手回复的正文用渐变色（background-clip: text），
 * 同时借助 CSS Custom Highlight API（::highlight(woodfish-rainbow-emoji)）
 * 让彩色 emoji 保持浏览器原生彩色字形，不拆字、不改动回复 DOM。
 */
module.exports = function rainbowText(ctx) {
  const HIGHLIGHT_NAME = 'woodfish-rainbow-emoji';
  const BODY_BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th';
  const HEADING_BLOCK = 'h1, h2, h3, h4, h5, h6';
  const BASE_EXCLUDED = [
    'a',
    'code',
    'pre',
    '.katex',
    '[data-code-block]',
    '[data-markdown-copy="inline-code"]',
  ];
  const MAYBE_EMOJI = /[\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\uD800-\uDFFF]/;
  const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);
  const EMPTY_RANGES = Object.freeze([]);
  const VIEWPORT_MARGIN = 160;
  const SCROLL_SETTLE_MS = 220;

  const sel = ctx.selectors || {};
  const assistantSel =
    typeof sel.assistantMarkdown === 'string' ? sel.assistantMarkdown.trim() : '';
  const dotCode = typeof sel.dotInlineCode === 'string' ? sel.dotInlineCode.trim() : '';
  const EXCLUDED = (dotCode ? [...BASE_EXCLUDED, dotCode] : BASE_EXCLUDED).join(', ');

  let emojiRegex = null;
  try {
    emojiRegex = new RegExp('\\p{RGI_Emoji}', 'vg');
  } catch {
    emojiRegex = null;
  }
  const hasStaticRange = typeof globalThis.StaticRange === 'function';
  const canHighlight = Boolean(
    assistantSel &&
    typeof document !== 'undefined' &&
    globalThis.CSS &&
    globalThis.CSS.highlights &&
    typeof globalThis.CSS.highlights.set === 'function' &&
    typeof globalThis.Highlight === 'function' &&
    typeof document.createTreeWalker === 'function' &&
    (hasStaticRange || typeof document.createRange === 'function') &&
    emojiRegex
  );

  function gradient() {
    const theme = ctx.theme();
    const p = ctx.params;
    if (p.colors === 'theme' && typeof theme.reply === 'string') return theme.reply;
    const stops = p.colors === 'rainbow' ? ctx.rainbow : theme.stops;
    return `linear-gradient(${p.angle}deg, ${stops.map((c) => `color-mix(in oklab, ${c} ${p.strength}%, ${theme.foreground})`).join(', ')})`;
  }

  const isPerformanceMode = () =>
    typeof document !== 'undefined' &&
    document.documentElement?.getAttribute('data-woodfish-perf') === 'performance';
  const targetBodyBlock = () => (ctx.params.scope === 'headings' ? HEADING_BLOCK : BODY_BLOCK);

  function targetSelector() {
    if (ctx.params.scope === 'headings' && assistantSel) {
      return HEADING_BLOCK.split(', ')
        .map((tag) => `${assistantSel} ${tag}`)
        .join(', ');
    }
    return sel.bodyText;
  }

  function restyle() {
    const target = targetSelector();
    const dotCss = dotCode
      ? `\n${dotCode} {\n  background: color-mix(in srgb, var(--color-background-secondary-ghost-hover) 60%, var(--color-text) 6%);\n  color: inherit;\n  -webkit-text-fill-color: inherit;\n}`
      : '';
    const hlCss = canHighlight
      ? `\n::highlight(${HIGHLIGHT_NAME}) {\n  color: var(--woodfish-rainbow-text-emoji-color, currentColor);\n  -webkit-text-fill-color: var(--woodfish-rainbow-text-emoji-color, currentColor);\n}`
      : '';
    const listCss =
      ctx.params.scope === 'headings'
        ? ''
        : `\n${assistantSel} li {\n  list-style-position: inside;\n}`;
    ctx.style(`
${target} {
  background-image: var(--woodfish-rainbow-text-gradient, ${gradient()}) !important;
  background-clip: text !important;
  -webkit-background-clip: text !important;
  -webkit-text-fill-color: transparent !important;
}
:root[data-woodfish-perf="performance"] :is(${target}) {
  background-image: none !important;
  background-clip: border-box !important;
  -webkit-background-clip: border-box !important;
  -webkit-text-fill-color: currentColor !important;
}
${assistantSel} :is(a, code, pre, .katex, [data-code-block]) {
  -webkit-text-fill-color: currentColor !important;
}${listCss}${dotCss}${hlCss}`);
  }

  let onModeOrParamChange = null;
  function applyStyleAndState() {
    restyle();
    if (onModeOrParamChange) onModeOrParamChange();
  }

  ctx.onTheme(applyStyleAndState);
  restyle();
  if (!canHighlight) return { update: restyle };

  const highlight = new Highlight();
  CSS.highlights.set(HIGHLIGHT_NAME, highlight);

  let textCache = new WeakMap();
  const trackedEmojiNodes = new Set();
  const observedContainers = new Set();
  const pendingBlocks = new Set();
  const pendingNodes = new Set();
  const navCheckTimers = new Set();
  const containerSizes = new WeakMap();
  const cleanups = [];

  let disposed = false;
  let lastPerf = isPerformanceMode();
  let lastScope = ctx.params.scope;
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

  const stripSelected = (s) =>
    typeof s === 'string' ? s.replace(/\[aria-selected=(?:"true"|'true'|true)\]/gi, '').trim() : '';
  const joinSel = (list) => list.filter((s) => typeof s === 'string' && s.trim()).join(', ');
  const scopeSelectors = [sel.timeline, sel.dotRoot].filter(
    (s) => typeof s === 'string' && s.trim()
  );
  const threadClickSel = joinSel([sel.threadRow, stripSelected(sel.activeTab), '[role="tab"]']);
  const sidebarProbeSel = joinSel([sel.threadRow, '[data-sidebar-navigation-root]']);

  const qAll = (s) => {
    try {
      return s ? document.querySelectorAll(s) : [];
    } catch {
      return [];
    }
  };
  const matches = (el, s) => {
    try {
      return Boolean(el && s && el.matches && el.matches(s));
    } catch {
      return false;
    }
  };
  const closest = (el, s) => {
    try {
      return el && s && el.closest ? el.closest(s) : null;
    } catch {
      return null;
    }
  };
  const targetEl = (t) =>
    !t ? null : t.nodeType === 1 ? t : t.nodeType === 3 ? t.parentElement : null;
  const isEditable = (el) =>
    Boolean(
      el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable ||
        closest(el, '[contenteditable="true"], [contenteditable=""]'))
    );
  const hasUserScrollIntent = () => pointerDragging || Date.now() <= userScrollIntentUntil;
  const isStreamActive = () => streamActiveUntil > 0 && Date.now() <= streamActiveUntil;
  const isVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const clearTimer = (id) => id !== null && globalThis.clearTimeout(id);

  function listen(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    if (typeof ctx.on === 'function') return ctx.on(target, type, handler, options);
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  function hookHistory(name, cb) {
    const hist = typeof window !== 'undefined' && window.history;
    const orig = hist && hist[name];
    if (typeof orig !== 'function') return;
    const wrapped = function (...args) {
      const res = orig.apply(this, args);
      if (!disposed) cb();
      return res;
    };
    try {
      hist[name] = wrapped;
      cleanups.push(() => {
        if (hist[name] === wrapped) hist[name] = orig;
      });
    } catch {
      // Ignore read-only history objects.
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

  function cancelPendingWork(includeStream = true) {
    clearTimer(deferredTimer);
    deferredTimer = null;
    deferredDueAt = 0;
    clearTimer(clickProbeTimer);
    clickProbeTimer = null;
    if (includeStream) {
      clearTimer(streamTimer);
      streamTimer = null;
    }
    cancelIdle();
  }

  function cancelAllTimers() {
    cancelPendingWork(true);
    for (const t of navCheckTimers) globalThis.clearTimeout(t);
    navCheckTimers.clear();
    if (probeTimer !== null) {
      globalThis.clearInterval(probeTimer);
      probeTimer = null;
    }
    clearTimer(settleTimer);
    settleTimer = null;
  }

  const getRect = (el, cache) => {
    if (!cache) return el.getBoundingClientRect();
    let r = cache.get(el);
    if (!r) {
      r = el.getBoundingClientRect();
      cache.set(el, r);
    }
    return r;
  };
  const inMargin = (r, vh, vw, my, mx) =>
    (r.width !== 0 || r.height !== 0) &&
    !(vh > 0 && (r.bottom < -my || r.top > vh + my)) &&
    !(vw > 0 && (r.right < -mx || r.left > vw + mx));

  const outOfScan = (el, cache, vh, vw) => {
    const r = getRect(el, cache);
    return (
      (r.width !== 0 || r.height !== 0) && !inMargin(r, vh, vw, VIEWPORT_MARGIN, VIEWPORT_MARGIN)
    );
  };

  function makeRange(node, start, end) {
    if (hasStaticRange) {
      return new globalThis.StaticRange({
        startContainer: node,
        startOffset: start,
        endContainer: node,
        endOffset: end,
      });
    }
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    return r;
  }

  function clearAllHighlights() {
    pendingBlocks.clear();
    pendingNodes.clear();
    trackedEmojiNodes.clear();
    highlight.clear();
    textCache = new WeakMap();
  }

  function clearNodeRanges(node, cached) {
    if (!cached || !cached.ranges.length) return;
    for (const r of cached.ranges) highlight.delete(r);
    trackedEmojiNodes.delete(node);
  }

  function syncTextNode(node, root) {
    const data = node.data;
    const cached = textCache.get(node);
    const hasHighlight = typeof highlight.has === 'function';
    if (
      cached &&
      cached.text === data &&
      cached.ranges.every(
        (r) =>
          !r.collapsed &&
          r.startContainer === node &&
          r.endContainer === node &&
          r.startOffset >= 0 &&
          r.endOffset > r.startOffset &&
          r.endOffset <= data.length &&
          (!hasHighlight || highlight.has(r))
      )
    ) {
      if (root && cached.root !== root) cached.root = root;
      return;
    }
    clearNodeRanges(node, cached);
    if (!data || !MAYBE_EMOJI.test(data)) {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES, root: root || null });
      return;
    }
    const parent = node.parentElement;
    const block = parent && closest(parent, targetBodyBlock());
    if (!block || (root && !root.contains(block))) {
      textCache.delete(node);
      return;
    }
    emojiRegex.lastIndex = 0;
    const ranges = [];
    let m;
    while ((m = emojiRegex.exec(data)) !== null) {
      const range = makeRange(node, m.index, m.index + m[0].length);
      highlight.add(range);
      ranges.push(range);
    }
    if (ranges.length) {
      trackedEmojiNodes.add(node);
      textCache.set(node, { text: data, ranges, root: root || null });
    } else {
      textCache.set(node, { text: data, ranges: EMPTY_RANGES, root: root || null });
    }
  }

  const baseFilter = {
    acceptNode(node) {
      if (node.nodeType === 1) {
        return matches(node, EXCLUDED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  };

  function scanElement(element, root, clipCache, vh, vw) {
    if (element.nodeType === 1 && matches(element, EXCLUDED)) return;
    const filter = clipCache
      ? {
          acceptNode(node) {
            if (node.nodeType === 1) {
              if (matches(node, EXCLUDED)) return NodeFilter.FILTER_REJECT;
              if (matches(node, BODY_BLOCK) && outOfScan(node, clipCache, vh, vw)) {
                return NodeFilter.FILTER_REJECT;
              }
              return NodeFilter.FILTER_SKIP;
            }
            return NodeFilter.FILTER_ACCEPT;
          },
        }
      : baseFilter;
    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      filter
    );
    for (let cur = walker.nextNode(); cur; cur = walker.nextNode()) {
      if (clipCache && cur.parentElement && outOfScan(cur.parentElement, clipCache, vh, vw)) {
        continue;
      }
      syncTextNode(cur, root);
    }
  }

  function pruneStaleNodes(rectCache, vh, vw, my, mx) {
    for (const node of trackedEmojiNodes) {
      const cached = textCache.get(node);
      const drop = () => {
        clearNodeRanges(node, cached);
        textCache.delete(node);
      };
      const parent = node.isConnected ? node.parentElement : null;
      const root =
        parent &&
        (cached && cached.root && cached.root.isConnected
          ? cached.root
          : closest(parent, assistantSel));
      if (!root || !root.isConnected) {
        drop();
        continue;
      }
      const rootRect = getRect(root, rectCache);
      if (!inMargin(rootRect, vh, vw, my, mx)) {
        drop();
        continue;
      }
      if (vh > 0 && rootRect.height > my) {
        const pRect = getRect(parent, rectCache);
        if ((pRect.width > 0 || pRect.height > 0) && !inMargin(pRect, vh, vw, my, mx)) drop();
      }
    }
  }

  const needsDiscovery = () =>
    observedContainers.size === 0 || [...observedContainers].some((el) => !el.isConnected);

  function collectScopes(roots) {
    const targets = new Set();
    for (const s of scopeSelectors) {
      for (const el of qAll(s)) {
        if (el !== document.body && el !== document.documentElement) targets.add(el);
      }
    }
    if (targets.size) return targets;
    for (const root of roots || qAll(assistantSel)) {
      const p = root.parentElement;
      const safe =
        p &&
        p !== document.body &&
        p !== document.documentElement &&
        (!sidebarProbeSel || !p.querySelector(sidebarProbeSel));
      targets.add(safe ? p : root);
    }
    return targets;
  }

  const containerObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          if (disposed || scrolling) return;
          scheduleDeferredScan(isStreamActive() ? 400 : 120);
        })
      : null;

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          if (disposed || scrolling) return;
          let changed = false;
          for (const e of entries) {
            const w = Math.round(e.contentRect.width);
            const h = Math.round(e.contentRect.height);
            const prev = containerSizes.get(e.target);
            containerSizes.set(e.target, { w, h });
            if (prev && (prev.w !== w || prev.h !== h)) changed = true;
          }
          if (changed) scheduleDeferredScan(SCROLL_SETTLE_MS);
        })
      : null;

  function startProbe() {
    if (disposed || probeTimer !== null) return;
    probeTimer = globalThis.setInterval(() => {
      if (disposed || !needsDiscovery()) {
        globalThis.clearInterval(probeTimer);
        probeTimer = null;
        return;
      }
      if (scrolling || !isVisible()) return;
      const next = collectScopes();
      if (!next.size) return;
      syncObservers(undefined, next);
      if (!needsDiscovery()) {
        globalThis.clearInterval(probeTimer);
        probeTimer = null;
        scheduleIdleScan();
      }
    }, 350);
  }

  function syncObservers(roots, precollected) {
    if (!containerObserver && !resizeObserver) return false;
    const next = precollected || collectScopes(roots);
    let changed = false;
    for (const el of observedContainers) {
      if (!el.isConnected || !next.has(el)) {
        observedContainers.delete(el);
        if (resizeObserver) resizeObserver.unobserve(el);
        changed = true;
      }
    }
    for (const el of next) {
      if (!observedContainers.has(el)) {
        observedContainers.add(el);
        if (resizeObserver) resizeObserver.observe(el);
        changed = true;
      }
    }
    if (changed && containerObserver) {
      containerObserver.disconnect();
      for (const el of observedContainers) {
        containerObserver.observe(el, { childList: true, subtree: true, characterData: true });
      }
    }
    if (needsDiscovery()) startProbe();
    else if (probeTimer !== null) {
      globalThis.clearInterval(probeTimer);
      probeTimer = null;
    }
    return changed;
  }

  function runVisibleScan() {
    idleHandle = null;
    if (disposed || scrolling) return;
    if (isPerformanceMode()) {
      clearAllHighlights();
      return;
    }
    pendingBlocks.clear();
    pendingNodes.clear();
    const rectCache = new Map();
    const vh =
      typeof window !== 'undefined'
        ? window.innerHeight || document.documentElement.clientHeight || 0
        : 0;
    const vw =
      typeof window !== 'undefined'
        ? window.innerWidth || document.documentElement.clientWidth || 0
        : 0;
    const my = vh > 0 ? Math.max(vh * 2, VIEWPORT_MARGIN * 2) : 0;
    const mx = vw > 0 ? Math.max(vw * 2, VIEWPORT_MARGIN * 2) : 0;
    pruneStaleNodes(rectCache, vh, vw, my, mx);
    const roots = qAll(assistantSel);
    syncObservers(roots);
    for (const root of roots) {
      const r = getRect(root, rectCache);
      if (!inMargin(r, vh, vw, VIEWPORT_MARGIN, VIEWPORT_MARGIN)) continue;
      scanElement(root, root, vh > 0 && r.height > my ? rectCache : null, vh, vw);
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
    }
    deferredDueAt = dueAt;
    deferredTimer = globalThis.setTimeout(() => {
      deferredTimer = null;
      deferredDueAt = 0;
      if (!disposed && !scrolling) scheduleIdleScan();
    }, delay);
  }

  function checkSwap() {
    if (disposed || scrolling) return;
    const next = collectScopes();
    if (
      needsDiscovery() ||
      next.size !== observedContainers.size ||
      [...next].some((el) => !observedContainers.has(el))
    ) {
      syncObservers(undefined, next);
      if (!needsDiscovery()) scheduleIdleScan();
    }
  }

  function scheduleNavResync() {
    if (disposed) return;
    if (scrolling) {
      pendingResync = true;
      return;
    }
    scheduleDeferredScan(SCROLL_SETTLE_MS);
    for (const t of navCheckTimers) globalThis.clearTimeout(t);
    navCheckTimers.clear();
    for (const delay of [220, 550, 1000]) {
      const t = globalThis.setTimeout(() => {
        navCheckTimers.delete(t);
        if (disposed) return;
        if (scrolling) pendingResync = true;
        else checkSwap();
      }, delay);
      navCheckTimers.add(t);
    }
  }

  function flushStream() {
    streamTimer = null;
    if (disposed || scrolling || isPerformanceMode()) return;
    if (needsDiscovery()) syncObservers();
    const blocks = [...pendingBlocks];
    const nodes = [...pendingNodes];
    pendingBlocks.clear();
    pendingNodes.clear();
    for (const block of blocks) {
      if (!block.isConnected || closest(block, EXCLUDED)) continue;
      const root = closest(block, assistantSel);
      if (root) scanElement(block, root);
    }
    for (const node of nodes) {
      const parent = node.isConnected ? node.parentElement : null;
      if (!parent || closest(parent, EXCLUDED)) continue;
      const root = closest(parent, assistantSel);
      if (root) syncTextNode(node, root);
    }
  }

  function onSettled() {
    settleTimer = null;
    if (disposed) return;
    scrolling = false;
    userScrollSession = false;
    if (pendingResync) {
      pendingResync = false;
      syncObservers();
      scheduleNavResync();
    }
    scheduleIdleScan();
  }

  function enterScrollPause() {
    scrolling = true;
    cancelPendingWork(true);
    clearTimer(settleTimer);
    settleTimer = globalThis.setTimeout(onSettled, SCROLL_SETTLE_MS);
  }

  const markUserScroll = () => {
    if (!disposed) userScrollIntentUntil = Date.now() + 350;
  };
  const onPointerEnd = () => {
    pointerDragging = false;
  };

  listen(document, 'wheel', markUserScroll, { capture: true, passive: true });
  listen(document, 'touchstart', markUserScroll, { capture: true, passive: true });
  listen(document, 'touchmove', markUserScroll, { capture: true, passive: true });
  listen(document, 'pointerdown', () => !disposed && (pointerDragging = true), {
    capture: true,
    passive: true,
  });
  listen(
    document,
    'keydown',
    (e) => {
      if (disposed || !e) return;
      if (scrolling) {
        if (SCROLL_KEYS.has(e.key)) markUserScroll();
        else if (e.key === 'Enter') pendingResync = true;
        return;
      }
      const target = targetEl(e.target);
      if (SCROLL_KEYS.has(e.key) && !isEditable(target)) markUserScroll();
      if ((e.key === 'Enter' || e.key === ' ') && target && closest(target, threadClickSel)) {
        scheduleNavResync();
      }
    },
    { capture: true, passive: true }
  );
  listen(
    document,
    'scroll',
    () => {
      if (disposed) return;
      const user = userScrollSession || hasUserScrollIntent();
      if (!user && isStreamActive()) return cancelPendingWork(false);
      if (user) userScrollSession = true;
      enterScrollPause();
    },
    { capture: true, passive: true }
  );
  listen(
    document,
    'click',
    (e) => {
      if (disposed) return;
      if (scrolling) {
        pendingResync = true;
        return;
      }
      const target = targetEl(e && e.target);
      if (!target) return;
      if (threadClickSel && closest(target, threadClickSel)) return scheduleNavResync();
      clearTimer(clickProbeTimer);
      clickProbeTimer = globalThis.setTimeout(() => {
        clickProbeTimer = null;
        checkSwap();
      }, 180);
    },
    { capture: true, passive: true }
  );
  listen(
    document,
    'visibilitychange',
    () => {
      if (disposed) return;
      if (!isVisible()) {
        pointerDragging = false;
        userScrollIntentUntil = 0;
        return;
      }
      if (needsDiscovery()) {
        startProbe();
        if (!scrolling) scheduleIdleScan();
      } else if (pendingResync && !scrolling) {
        pendingResync = false;
        scheduleIdleScan();
      }
    },
    { passive: true }
  );
  if (typeof window !== 'undefined') {
    listen(window, 'pointerup', onPointerEnd, { passive: true });
    listen(window, 'pointercancel', onPointerEnd, { passive: true });
    listen(window, 'blur', onPointerEnd, { passive: true });
    listen(window, 'resize', () => !disposed && enterScrollPause(), { passive: true });
    listen(window, 'popstate', scheduleNavResync, { passive: true });
    hookHistory('pushState', scheduleNavResync);
    hookHistory('replaceState', scheduleNavResync);
  }

  if (typeof ctx.onInsert === 'function') {
    ctx.onInsert((event) => {
      if (disposed || !event || event.source !== 'ai') return;
      if (userScrollSession || hasUserScrollIntent()) return;
      streamActiveUntil = Date.now() + 1500;
      if (scrolling && !userScrollSession) {
        scrolling = false;
        clearTimer(settleTimer);
        settleTimer = null;
      }
      if (event.block && event.block.nodeType === 1) pendingBlocks.add(event.block);
      else if (event.node && event.node.nodeType === 3) pendingNodes.add(event.node);
      else return;
      clearTimer(deferredTimer);
      deferredTimer = null;
      deferredDueAt = 0;
      if (streamTimer === null) streamTimer = globalThis.setTimeout(flushStream, 80);
    });
  }
  if (typeof ctx.onStreamEnd === 'function') {
    ctx.onStreamEnd(() => {
      streamActiveUntil = 0;
      if (!disposed && !scrolling) scheduleIdleScan();
    });
  }

  function syncModeAndScope() {
    if (disposed) return;
    const perf = isPerformanceMode();
    const scope = ctx.params.scope;
    const perfChanged = perf !== lastPerf;
    const scopeChanged = scope !== lastScope;
    lastPerf = perf;
    lastScope = scope;
    if (perf) {
      cancelPendingWork(true);
      clearAllHighlights();
      return;
    }
    if (perfChanged || scopeChanged) {
      clearAllHighlights();
      if (scrolling) pendingResync = true;
      else scheduleIdleScan();
    }
  }
  onModeOrParamChange = syncModeAndScope;

  const perfObserver =
    typeof MutationObserver === 'function' && document.documentElement
      ? new MutationObserver(() => {
          if (!disposed) syncModeAndScope();
        })
      : null;
  if (perfObserver) {
    perfObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-woodfish-perf'],
    });
  }

  scheduleIdleScan();
  return {
    update: applyStyleAndState,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAllTimers();
      if (perfObserver) perfObserver.disconnect();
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
      clearAllHighlights();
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
