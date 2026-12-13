import { CODEX_EFFECT_SELECTORS } from '../renderer/effects';

interface RainbowInstance {
  update?: () => void;
  dispose?: () => void;
}

type RainbowEffect = (ctx: Record<string, unknown>) => RainbowInstance;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rainbowText =
  require('../../../../packages/effects/builtin/rainbow-text/effect.js') as RainbowEffect;

class MockHighlight extends Set<AbstractRange> {
  constructor(...ranges: AbstractRange[]) {
    super(ranges);
  }
}

class MockStaticRange implements AbstractRange {
  readonly startContainer: Node;
  readonly startOffset: number;
  readonly endContainer: Node;
  readonly endOffset: number;
  readonly collapsed: boolean;

  constructor(init: StaticRangeInit) {
    this.startContainer = init.startContainer;
    this.startOffset = init.startOffset;
    this.endContainer = init.endContainer;
    this.endOffset = init.endOffset;
    this.collapsed =
      init.startContainer === init.endContainer && init.startOffset === init.endOffset;
  }
}

function makeRect(top: number, height: number, width = 400): DOMRect {
  return {
    x: 0,
    y: top,
    left: 0,
    top,
    right: width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  };
}

function setElementRect(element: Element, rect: DOMRect): void {
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect,
  });
}

function makeContext(overrides: Record<string, unknown> = {}) {
  let css = '';
  const insertHandlers: Array<(event: Record<string, unknown>) => void> = [];
  const streamEndHandlers: Array<() => void> = [];
  const themeHandlers: Array<() => void> = [];
  const cleanups: Array<() => void> = [];

  const ctx = {
    params: { colors: 'theme', strength: 42, angle: 135 },
    rainbow: ['#ff2d95', '#00ffff'],
    theme: () => ({
      mode: 'dark',
      stops: ['#ff2d95', '#00ffff'],
      foreground: '#fafafa',
      reply: 'linear-gradient(135deg, #f38ba8, #89b4fa)',
    }),
    selectors: CODEX_EFFECT_SELECTORS,
    onTheme: (fn: () => void) => themeHandlers.push(fn),
    onInsert: (fn: (event: Record<string, unknown>) => void) => insertHandlers.push(fn),
    onStreamEnd: (fn: () => void) => streamEndHandlers.push(fn),
    on: (
      target: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: AddEventListenerOptions
    ) => {
      target.addEventListener(type, listener, options);
      cleanups.push(() => target.removeEventListener(type, listener, options));
    },
    style: (next: string) => {
      css = next;
    },
    ...overrides,
  };

  return {
    ctx,
    getCss: () => css,
    emitInsert: (event: Record<string, unknown>) => insertHandlers.forEach((fn) => fn(event)),
    emitStreamEnd: () => streamEndHandlers.forEach((fn) => fn()),
    emitTheme: () => themeHandlers.forEach((fn) => fn()),
    cleanupListeners: () => cleanups.splice(0).forEach((fn) => fn()),
  };
}

function rangeTexts(highlight: Set<AbstractRange> | undefined): string[] {
  if (!highlight) return [];
  return [...highlight].map((range) => {
    const data = (range.startContainer as Text).data ?? '';
    return data.slice(range.startOffset, range.endOffset);
  });
}

describe('rainbow-text emoji highlight preservation', () => {
  const originalCSS = (globalThis as Record<string, unknown>).CSS;
  const originalHighlight = (globalThis as Record<string, unknown>).Highlight;
  const originalStaticRange = (globalThis as Record<string, unknown>).StaticRange;
  let highlightsMap: Map<string, MockHighlight>;

  beforeEach(() => {
    jest.useFakeTimers();
    highlightsMap = new Map();
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    (globalThis as Record<string, unknown>).CSS = { highlights: highlightsMap };
    (globalThis as Record<string, unknown>).Highlight = MockHighlight;
    (globalThis as Record<string, unknown>).StaticRange = MockStaticRange;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    (globalThis as Record<string, unknown>).CSS = originalCSS;
    (globalThis as Record<string, unknown>).Highlight = originalHighlight;
    (globalThis as Record<string, unknown>).StaticRange = originalStaticRange;
    document.body.innerHTML = '';
  });

  it('highlights RGI emojis in visible assistant replies and skips code, inline-code, links, Dot user bubbles and offscreen replies', () => {
    document.documentElement.setAttribute('data-woodfish-codex', 'true');
    document.body.innerHTML = `
      <aside data-sidebar-navigation-root><div id="side-item">Sidebar 😂</div></aside>
      <main data-app-action-timeline-scroll>
        <div id="visible-reply" data-markdown-text-style="assistant-message">
          <p>😂 先休息一下，然后继续 😂 🎉 👍🏽 👨‍👩‍👧‍👦 1️⃣ ❤️</p>
          <p><code>😂 code</code> <span data-markdown-copy="inline-code">🔥 inline</span> <a href="#">🎉 link</a> <span class="katex">✨</span></p>
          <div data-code-block="true"><pre><code>🚀 block</code></pre></div>
        </div>
        <div id="offscreen-reply" data-markdown-text-style="assistant-message">
          <p>🔥 很远的历史消息</p>
        </div>
        <div id="hidden-reply" data-markdown-text-style="assistant-message">
          <p>😎 隐藏线程</p>
        </div>
      </main>
      <div class="messaging-root messaging-embedded">
        <article class="message-row self">
          <div data-markdown-text-style="assistant-message"><p id="dot-user">🙈 用户消息</p></div>
        </article>
        <article class="message-row assistant" data-dot-message="true">
          <div class="message-text">
            <div id="dot-reply" data-markdown-text-style="assistant-message">
              <p>🥳 Dot 回复 <span class="InlineCode-abc" data-markdown-copy="true">🧪 dot-code</span></p>
            </div>
          </div>
        </article>
      </div>
    `;

    setElementRect(document.getElementById('visible-reply')!, makeRect(100, 120));
    setElementRect(document.getElementById('offscreen-reply')!, makeRect(2400, 120));
    setElementRect(document.getElementById('hidden-reply')!, makeRect(0, 0, 0));
    setElementRect(document.getElementById('dot-reply')!, makeRect(300, 80));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    expect(harness.getCss()).toContain('::highlight(woodfish-rainbow-emoji)');
    expect(harness.getCss()).toContain(
      'color: var(--woodfish-rainbow-text-emoji-color, currentColor);'
    );
    expect(harness.getCss()).toContain(
      '-webkit-text-fill-color: var(--woodfish-rainbow-text-emoji-color, currentColor);'
    );

    const hl = highlightsMap.get('woodfish-rainbow-emoji');
    expect(hl).toBeDefined();
    expect(rangeTexts(hl)).toEqual(['😂', '😂', '🎉', '👍🏽', '👨‍👩‍👧‍👦', '1️⃣', '❤️', '🥳']);
    for (const range of hl!) {
      expect(range).toBeInstanceOf(MockStaticRange);
    }

    instance.dispose?.();
    harness.cleanupListeners();
    document.documentElement.removeAttribute('data-woodfish-codex');
  });

  it('reuses cached ranges for unchanged text nodes without recreating Ranges', () => {
    document.body.innerHTML = `
      <main data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message">
          <p id="p1">😂 稳定段落</p>
        </div>
      </main>
    `;
    setElementRect(document.getElementById('reply')!, makeRect(100, 80));

    let staticCtorCalls = 0;
    (globalThis as Record<string, unknown>).StaticRange = class SpyStaticRange extends (
      MockStaticRange
    ) {
      constructor(init: StaticRangeInit) {
        staticCtorCalls += 1;
        super(init);
      }
    };
    const createRangeSpy = jest.spyOn(document, 'createRange');
    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    const firstRanges = [...hl];
    expect(firstRanges).toHaveLength(1);
    expect(staticCtorCalls).toBe(1);
    expect(createRangeSpy).toHaveBeenCalledTimes(0);

    // Trigger another idle scan via streamEnd; unchanged text node must perform 0 Range recreations.
    harness.emitStreamEnd();
    jest.advanceTimersByTime(50);

    expect(staticCtorCalls).toBe(1);
    expect([...hl]).toEqual(firstRanges);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('auto-discovers chat containers mounted after cold start and stops polling once bound', () => {
    // Cold start on Home / Settings page with no timeline or dotRoot mounted yet.
    document.body.innerHTML = `<div id="home-page">Welcome</div>`;

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(hl.size).toBe(0);

    // Dynamically mount a timeline 400ms later.
    jest.advanceTimersByTime(400);
    const timeline = document.createElement('main');
    timeline.setAttribute('data-app-action-timeline-scroll', '');
    timeline.innerHTML = `<div id="late-reply" data-markdown-text-style="assistant-message"><p>🚀 延迟挂载回复</p></div>`;
    document.body.append(timeline);
    setElementRect(document.getElementById('late-reply')!, makeRect(120, 80));

    // The lightweight probe discovers the container, binds observers, highlights, and stops polling.
    jest.advanceTimersByTime(450);
    expect(rangeTexts(hl)).toEqual(['🚀']);

    const querySpy = jest.spyOn(document, 'querySelectorAll');
    jest.advanceTimersByTime(2000);
    expect(querySpy).toHaveBeenCalledTimes(0);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('re-scans and highlights when clicking an unselected tab (including text node clicks) and recovers click during scroll', () => {
    document.body.innerHTML = `
      <div data-app-shell-tab-controller>
        <button id="tab-chat" role="tab" aria-selected="false"><span>对话</span></button>
        <button id="tab-trace" role="tab" aria-selected="true">轨迹</button>
      </div>
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message"><p>🎯 切回对话后可见</p></div>
      </main>
    `;
    const reply = document.getElementById('reply')!;
    const tabChat = document.getElementById('tab-chat')!;
    const tabText = tabChat.querySelector('span')!.firstChild!;
    // Initially hidden (tab is on 轨迹).
    setElementRect(reply, makeRect(0, 0, 0));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(hl.size).toBe(0);

    // Click the unselected tab's inner Text node during capture phase (aria-selected is still "false").
    tabText.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    tabChat.setAttribute('aria-selected', 'true');
    setElementRect(reply, makeRect(100, 80));

    jest.advanceTimersByTime(280);
    expect(rangeTexts(hl)).toEqual(['🎯']);

    // Click while actively scrolling must not be dropped (pendingResync runs after scroll settles).
    const timeline = document.getElementById('timeline')!;
    document.dispatchEvent(new Event('wheel', { bubbles: true }));
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    tabChat.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const r2 = document.createElement('div');
    r2.setAttribute('data-markdown-text-style', 'assistant-message');
    r2.innerHTML = '<p>🌟 滚屏点击切页</p>';
    setElementRect(r2, makeRect(220, 80));
    timeline.append(r2);

    // Still scrolling -> zero work.
    jest.advanceTimersByTime(100);
    expect(rangeTexts(hl)).toEqual(['🎯']);

    // Scroll settles -> pendingResync triggers scan and highlights new reply.
    jest.advanceTimersByTime(200);
    expect(rangeTexts(hl)).toEqual(['🎯', '🌟']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('rebinds and highlights after async >220ms conversation switch (unmount old + mount new at 320ms)', () => {
    document.body.innerHTML = `
      <aside data-sidebar-navigation-root>
        <div id="row-2" data-app-action-sidebar-thread-row>Thread 2</div>
      </aside>
      <main id="old-timeline" data-app-action-timeline-scroll>
        <div id="r-old" data-markdown-text-style="assistant-message"><p>😂 旧会话</p></div>
      </main>
    `;
    setElementRect(document.getElementById('r-old')!, makeRect(100, 80));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hl)).toEqual(['😂']);

    // Click thread row, unmount old container immediately, mount new container 320ms later (>220ms).
    document.getElementById('row-2')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.getElementById('old-timeline')!.remove();

    jest.advanceTimersByTime(320);
    const nextTimeline = document.createElement('main');
    nextTimeline.id = 'new-timeline';
    nextTimeline.setAttribute('data-app-action-timeline-scroll', '');
    nextTimeline.innerHTML = `<div id="r-new" data-markdown-text-style="assistant-message"><p>🥳 异步新会话</p></div>`;
    document.body.append(nextTimeline);
    setElementRect(document.getElementById('r-new')!, makeRect(100, 80));

    jest.advanceTimersByTime(450);
    expect(rangeTexts(hl)).toEqual(['🥳']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('recovers when a reused Text node is cleared and rewritten with identical text (both live Range and StaticRange) and does not cache unwrapped text', () => {
    // Part A: Live Range fallback detects collapsed cached Range and rebuilds it.
    (globalThis as Record<string, unknown>).StaticRange = undefined;
    document.body.innerHTML = `
      <main data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message">
          <p id="p1">😂 hello</p>
        </div>
      </main>
    `;
    const reply = document.getElementById('reply')!;
    const p1 = document.getElementById('p1')!;
    const textNode = p1.firstChild as Text;
    setElementRect(reply, makeRect(100, 80));

    const harnessLive = makeContext();
    const liveInstance = rainbowText(harnessLive.ctx);
    jest.advanceTimersByTime(50);

    const hlLive = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hlLive)).toEqual(['😂']);
    const originalRange = [...hlLive][0] as Range;

    // Clear and rewrite identical string: live Range collapses to (0, 0).
    textNode.data = '';
    textNode.data = '😂 hello';
    expect(originalRange.collapsed).toBe(true);

    // Next scan must detect collapsed range and replace it with a valid non-collapsed range.
    harnessLive.emitStreamEnd();
    jest.advanceTimersByTime(50);
    const rebuiltRange = [...hlLive][0] as Range;
    expect(rebuiltRange).not.toBe(originalRange);
    expect(rebuiltRange.collapsed).toBe(false);
    expect(rangeTexts(hlLive)).toEqual(['😂']);

    liveInstance.dispose?.();
    harnessLive.cleanupListeners();

    // Part B: StaticRange primary path stays valid and non-collapsed across clear + rewrite,
    // and unwrapped text later moved into <p> is not permanently stuck in EMPTY_RANGES cache.
    (globalThis as Record<string, unknown>).StaticRange = MockStaticRange;
    document.body.innerHTML = `
      <main data-app-action-timeline-scroll>
        <div id="reply2" data-markdown-text-style="assistant-message">
          <p id="p2">😂 hello</p>
          <span id="bare">🌈 稍后包进段落</span>
        </div>
      </main>
    `;
    const reply2 = document.getElementById('reply2')!;
    const p2Text = document.getElementById('p2')!.firstChild as Text;
    const bareSpan = document.getElementById('bare')!;
    setElementRect(reply2, makeRect(100, 120));

    const harnessStatic = makeContext();
    const staticInstance = rainbowText(harnessStatic.ctx);
    jest.advanceTimersByTime(50);

    const hlStatic = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hlStatic)).toEqual(['😂']);

    p2Text.data = '';
    p2Text.data = '😂 hello';
    const p = document.createElement('p');
    p.append(bareSpan);
    reply2.append(p);

    harnessStatic.emitStreamEnd();
    jest.advanceTimersByTime(50);
    expect(rangeTexts(hlStatic)).toEqual(['😂', '🌈']);
    for (const r of hlStatic) {
      expect(r.collapsed).toBe(false);
    }

    staticInstance.dispose?.();
    harnessStatic.cleanupListeners();
  });

  it('keeps coloring streaming AI emojis during programmatic auto-scroll without user scroll intent', async () => {
    document.body.innerHTML = `
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message">
          <p id="p1">开始回答</p>
        </div>
      </main>
    `;
    const timeline = document.getElementById('timeline')!;
    const reply = document.getElementById('reply')!;
    const p1 = document.getElementById('p1')!;
    setElementRect(reply, makeRect(100, 80));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(hl.size).toBe(0);

    // User typing in composer must still be ignored.
    harness.emitInsert({ source: 'user', block: p1, node: p1.firstChild, text: '😂' });
    jest.advanceTimersByTime(100);
    expect(hl.size).toBe(0);

    // Simulate continuous AI streaming with programmatic auto-scroll every 40ms (no wheel/drag).
    (p1.firstChild as Text).data = '开始回答 😂';
    harness.emitInsert({ source: 'ai', block: p1, node: p1.firstChild, text: ' 😂' });
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    jest.advanceTimersByTime(40);
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    jest.advanceTimersByTime(50);

    // Within 90ms (even though auto-scroll fired <220ms ago), emoji is already restored!
    expect(rangeTexts(hl)).toEqual(['😂']);

    // Continue streaming with another emoji and programmatic auto-scroll.
    (p1.firstChild as Text).data = '开始回答 😂 继续吐字 🎉';
    harness.emitInsert({ source: 'ai', block: p1, node: p1.firstChild, text: ' 继续吐字 🎉' });
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    jest.advanceTimersByTime(90);
    expect(rangeTexts(hl)).toEqual(['😂', '🎉']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('does strictly zero closest/walker/range work during manual user scrolling and balances all window & document listeners across 10 toggles', async () => {
    document.body.innerHTML = `
      <aside data-sidebar-navigation-root><div id="side-label">Thread 1</div></aside>
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="r1" data-markdown-text-style="assistant-message"><p>😂 第一条</p></div>
        <div id="r2" data-markdown-text-style="assistant-message"><p>🎉 第二条</p></div>
      </main>
    `;
    const r1 = document.getElementById('r1')!;
    const r2 = document.getElementById('r2')!;
    const timeline = document.getElementById('timeline')!;
    const sideLabel = document.getElementById('side-label')!;
    setElementRect(r1, makeRect(100, 80));
    setElementRect(r2, makeRect(2000, 80));

    let staticCtorCalls = 0;
    (globalThis as Record<string, unknown>).StaticRange = class SpyStaticRange extends (
      MockStaticRange
    ) {
      constructor(init: StaticRangeInit) {
        staticCtorCalls += 1;
        super(init);
      }
    };

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hl)).toEqual(['😂']);

    const closestSpy = jest.spyOn(Element.prototype, 'closest');
    const walkerSpy = jest.spyOn(document, 'createTreeWalker');
    const rangeSpy = jest.spyOn(document, 'createRange');
    staticCtorCalls = 0;

    // 25 sidebar mutations must trigger 0 scans and 0 Range allocations.
    for (let i = 0; i < 25; i += 1) {
      sideLabel.textContent = `Thread updated ${i} 😂`;
      await Promise.resolve();
    }
    jest.advanceTimersByTime(500);
    expect(closestSpy).toHaveBeenCalledTimes(0);
    expect(walkerSpy).toHaveBeenCalledTimes(0);
    expect(rangeSpy).toHaveBeenCalledTimes(0);
    expect(staticCtorCalls).toBe(0);

    // Simulate continuous manual scrolling (wheel + scroll) with history replacement & concurrent AI insert.
    for (let i = 0; i < 20; i += 1) {
      document.dispatchEvent(new Event('wheel', { bubbles: true }));
      timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
      if (i === 10) {
        r1.remove();
        setElementRect(r2, makeRect(120, 80));
        const r3 = document.createElement('div');
        r3.setAttribute('data-markdown-text-style', 'assistant-message');
        r3.innerHTML = '<p>✨ 新进视口</p>';
        setElementRect(r3, makeRect(240, 80));
        timeline.append(r3);
        harness.emitInsert({ source: 'ai', block: r3.firstElementChild, text: '✨' });
      }
      await Promise.resolve();
      jest.advanceTimersByTime(16);
    }

    // Strictly zero ownership checks, zero traversal, zero Range/StaticRange creation during manual scroll.
    expect(closestSpy).toHaveBeenCalledTimes(0);
    expect(walkerSpy).toHaveBeenCalledTimes(0);
    expect(rangeSpy).toHaveBeenCalledTimes(0);
    expect(staticCtorCalls).toBe(0);

    // After scroll settles (>220ms) + idle tick, r1 is lazily pruned and r2/r3 are highlighted.
    jest.advanceTimersByTime(260);
    expect(rangeTexts(hl)).toEqual(['🎉', '✨']);

    instance.dispose?.();
    harness.cleanupListeners();

    // Verify window & document listeners and history methods are strictly balanced across 10 toggles.
    const docAdd = jest.spyOn(document, 'addEventListener');
    const docRemove = jest.spyOn(document, 'removeEventListener');
    const winAdd = jest.spyOn(window, 'addEventListener');
    const winRemove = jest.spyOn(window, 'removeEventListener');
    const origPushState = window.history.pushState;
    const origReplaceState = window.history.replaceState;

    for (let i = 0; i < 10; i += 1) {
      const toggleHarness = makeContext({ on: undefined });
      const toggleInstance = rainbowText(toggleHarness.ctx);
      jest.advanceTimersByTime(50);
      expect(highlightsMap.get('woodfish-rainbow-emoji')?.size).toBe(2);
      toggleInstance.dispose?.();
      expect(highlightsMap.has('woodfish-rainbow-emoji')).toBe(false);
    }

    expect(docAdd.mock.calls.length).toBeGreaterThan(0);
    expect(docRemove.mock.calls.length).toBe(docAdd.mock.calls.length);
    expect(winAdd.mock.calls.length).toBeGreaterThan(0);
    expect(winRemove.mock.calls.length).toBe(winAdd.mock.calls.length);
    expect(window.history.pushState).toBe(origPushState);
    expect(window.history.replaceState).toBe(origReplaceState);
  });

  it('degrades gracefully when CSS.highlights is absent, CSS.highlights.set is missing, or /v RegExp throws SyntaxError', () => {
    document.body.innerHTML = `
      <main data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message"><p>😂 降级测试</p></div>
      </main>
    `;
    setElementRect(document.getElementById('reply')!, makeRect(100, 80));

    // Case 1: CSS.highlights completely missing.
    (globalThis as Record<string, unknown>).CSS = undefined;
    (globalThis as Record<string, unknown>).Highlight = undefined;
    const h1 = makeContext();
    expect(() => {
      const inst = rainbowText(h1.ctx);
      jest.advanceTimersByTime(100);
      inst.update?.();
      inst.dispose?.();
    }).not.toThrow();
    expect(h1.getCss()).toContain('background-clip: text !important;');
    expect(h1.getCss()).not.toContain('::highlight(woodfish-rainbow-emoji)');
    h1.cleanupListeners();

    // Case 2: CSS.highlights exists but .set is not a function.
    (globalThis as Record<string, unknown>).CSS = { highlights: {} };
    (globalThis as Record<string, unknown>).Highlight = MockHighlight;
    const h2 = makeContext();
    expect(() => {
      const inst = rainbowText(h2.ctx);
      inst.dispose?.();
    }).not.toThrow();
    expect(h2.getCss()).not.toContain('::highlight(woodfish-rainbow-emoji)');
    h2.cleanupListeners();

    // Case 3: RegExp with 'vg' flag throws SyntaxError.
    (globalThis as Record<string, unknown>).CSS = { highlights: highlightsMap };
    const OrigRegExp = globalThis.RegExp;
    const regExpSpy = jest.spyOn(globalThis, 'RegExp').mockImplementation(((
      pattern: string | RegExp,
      flags?: string
    ) => {
      if (flags === 'vg') {
        throw new SyntaxError('Invalid flags supplied to RegExp constructor');
      }
      return new OrigRegExp(pattern, flags);
    }) as typeof RegExp);

    const h3 = makeContext();
    expect(() => {
      const inst = rainbowText(h3.ctx);
      jest.advanceTimersByTime(100);
      inst.dispose?.();
    }).not.toThrow();
    expect(h3.getCss()).toContain('background-clip: text !important;');
    expect(h3.getCss()).not.toContain('::highlight(woodfish-rainbow-emoji)');
    regExpSpy.mockRestore();
    h3.cleanupListeners();
  });

  it('works cleanly with dsh-style :is() selectors including unselected conversation tabs', () => {
    const dshStyleSelectors = {
      assistantMarkdown: '[data-chat-flow-kind="assistant-step"]',
      bodyText:
        ':is([data-chat-flow-kind="assistant-step"] p, [data-chat-flow-kind="assistant-step"] li)',
      timeline: '[data-chat-flow]',
      threadRow: '[role="tree"] [role="treeitem"][data-row-key^="session:"]',
      activeTab:
        ':is([data-conversation-tabs] [role="tab"][aria-selected="true"], [data-dockkit-strip] [role="tab"][aria-selected="true"])',
    };
    document.body.innerHTML = `
      <div data-conversation-tabs role="tablist">
        <button id="dsh-chat-tab" role="tab" aria-selected="false">对话</button>
        <button id="dsh-trace-tab" role="tab" aria-selected="true">轨迹</button>
      </div>
      <div data-chat-flow>
        <div id="dsh-step" data-chat-flow-kind="assistant-step">
          <p>🎉 dsh 助手回复 <code>😂 code</code></p>
        </div>
      </div>
    `;
    const step = document.getElementById('dsh-step')!;
    setElementRect(step, makeRect(0, 0, 0));

    const harness = makeContext({ selectors: dshStyleSelectors });
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(hl.size).toBe(0);

    // Click unselected dsh "对话" tab and make the reply visible.
    const chatTab = document.getElementById('dsh-chat-tab')!;
    chatTab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    chatTab.setAttribute('aria-selected', 'true');
    setElementRect(step, makeRect(100, 80));

    jest.advanceTimersByTime(280);
    expect(rangeTexts(hl)).toEqual(['🎉']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('prunes hidden threads (0x0) and replies scrolled >2 viewports away so highlight.size stays bounded', () => {
    document.body.innerHTML = `
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="r1" data-markdown-text-style="assistant-message"><p>😂 #1</p></div>
        <div id="r2" data-markdown-text-style="assistant-message"><p>🎉 #2</p></div>
        <div id="r3" data-markdown-text-style="assistant-message"><p>🚀 #3</p></div>
        <div id="r4" data-markdown-text-style="assistant-message"><p>✨ #4</p></div>
      </main>
    `;
    const timeline = document.getElementById('timeline')!;
    const r1 = document.getElementById('r1')!;
    const r2 = document.getElementById('r2')!;
    const r3 = document.getElementById('r3')!;
    const r4 = document.getElementById('r4')!;

    // Initially r1 & r2 are visible; r3 & r4 are far below viewport.
    setElementRect(r1, makeRect(100, 80));
    setElementRect(r2, makeRect(300, 80));
    setElementRect(r3, makeRect(3000, 80));
    setElementRect(r4, makeRect(3200, 80));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hl)).toEqual(['😂', '🎉']);

    // Scroll down 3 viewports (>2 * 800px = 1600px): r1 & r2 move far above, r3 & r4 enter viewport.
    document.dispatchEvent(new Event('wheel', { bubbles: true }));
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    setElementRect(r1, makeRect(-2200, 80));
    setElementRect(r2, makeRect(-2000, 80));
    setElementRect(r3, makeRect(100, 80));
    setElementRect(r4, makeRect(300, 80));

    jest.advanceTimersByTime(260);
    // r1 and r2 must be evicted; highlight.size remains bounded at 2 instead of growing to 4.
    expect(hl.size).toBe(2);
    expect(rangeTexts(hl)).toEqual(['🚀', '✨']);

    // Hide the whole thread (0x0 rect, e.g., cached inactive thread) -> all ranges evicted.
    setElementRect(r3, makeRect(0, 0, 0));
    setElementRect(r4, makeRect(0, 0, 0));
    harness.emitStreamEnd();
    jest.advanceTimersByTime(50);
    expect(hl.size).toBe(0);

    // Scroll back up so r1 & r2 re-enter viewport -> ranges cleanly rebuilt.
    setElementRect(r1, makeRect(100, 80));
    setElementRect(r2, makeRect(300, 80));
    harness.emitStreamEnd();
    jest.advanceTimersByTime(50);
    expect(rangeTexts(hl)).toEqual(['😂', '🎉']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('prunes far-off paragraphs in a single tall 3000px reply without delete-then-recreate thrashing and reuses cached rects', () => {
    const PARAGRAPH_COUNT = 30;
    const PARAGRAPH_HEIGHT = 100;
    const TOTAL_HEIGHT = PARAGRAPH_COUNT * PARAGRAPH_HEIGHT; // 3000px > pruneMarginY (1600px)

    const paragraphsHtml = Array.from({ length: PARAGRAPH_COUNT }, (_, i) => {
      // Include two sibling text nodes in each paragraph to verify getCachedRect deduplication.
      return `<p id="tall-p-${i}">第 ${i} 段 😂<i> </i>尾部 🎉</p>`;
    }).join('');
    document.body.innerHTML = `
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="tall-reply" data-markdown-text-style="assistant-message">
          ${paragraphsHtml}
        </div>
      </main>
    `;

    const timeline = document.getElementById('timeline')!;
    const tallReply = document.getElementById('tall-reply')!;
    const paragraphs = Array.from({ length: PARAGRAPH_COUNT }, (_, i) =>
      document.getElementById(`tall-p-${i}`)!
    );
    const rectCallCounts = new Map<Element, number>();

    let currentScrollTop = 0;
    function applyTallLayout(scrollTop: number) {
      currentScrollTop = scrollTop;
      Object.defineProperty(tallReply, 'getBoundingClientRect', {
        configurable: true,
        value: () => makeRect(-currentScrollTop, TOTAL_HEIGHT),
      });
      for (let i = 0; i < paragraphs.length; i += 1) {
        const p = paragraphs[i];
        Object.defineProperty(p, 'getBoundingClientRect', {
          configurable: true,
          value: () => {
            rectCallCounts.set(p, (rectCallCounts.get(p) ?? 0) + 1);
            return makeRect(i * PARAGRAPH_HEIGHT - currentScrollTop, PARAGRAPH_HEIGHT);
          },
        });
      }
    }

    let staticCtorCalls = 0;
    (globalThis as Record<string, unknown>).StaticRange = class SpyStaticRange extends (
      MockStaticRange
    ) {
      constructor(init: StaticRangeInit) {
        staticCtorCalls += 1;
        super(init);
      }
    };

    applyTallLayout(0);
    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    // Only paragraphs intersecting [-160, 960] are scanned (0..9 -> 10 paragraphs * 2 emojis = 20).
    expect(hl.size).toBe(20);

    // Scroll down in steps so paragraphs 0..25 are highlighted (0..6 stay inside the 2*vh hysteresis band at scrollTop=1600).
    for (const nextScrollTop of [800, 1600]) {
      document.dispatchEvent(new Event('wheel', { bubbles: true }));
      timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
      applyTallLayout(nextScrollTop);
      jest.advanceTimersByTime(260);
    }
    const peakSize = hl.size;
    expect(peakSize).toBe(52);

    // Scroll to the bottom (scrollTop=2400): top paragraphs 0..6 drop below -1600px and must be evicted
    // without being immediately re-scanned in the same runVisibleScan pass.
    document.dispatchEvent(new Event('wheel', { bubbles: true }));
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    applyTallLayout(2400);
    rectCallCounts.clear();
    jest.advanceTimersByTime(260);

    const bottomSize = hl.size;
    expect(bottomSize).toBeLessThan(peakSize);
    expect(bottomSize).toBe(46);
    // Verify far-off top paragraphs (0..6, bottom <= -1700 < -1600) are evicted and bottom visible paragraph is highlighted.
    const highlightedParents = new Set(
      [...hl].map((r) => (r.startContainer as Text).parentElement?.id)
    );
    expect(highlightedParents.has('tall-p-0')).toBe(false);
    expect(highlightedParents.has('tall-p-6')).toBe(false);
    expect(highlightedParents.has('tall-p-29')).toBe(true);
    // Verify getCachedRect prevented duplicate getBoundingClientRect calls per paragraph despite 2 text nodes + prune + scan.
    for (const p of paragraphs) {
      expect(rectCallCounts.get(p) ?? 0).toBeLessThanOrEqual(1);
    }

    // Subsequent 3 idle scans with no content/scroll change must allocate strictly 0 new StaticRanges.
    const callsAfterSettle = staticCtorCalls;
    for (let i = 0; i < 3; i += 1) {
      harness.emitStreamEnd();
      jest.advanceTimersByTime(50);
    }
    expect(staticCtorCalls - callsAfterSettle).toBe(0);
    expect(hl.size).toBe(bottomSize);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('resets pointerDragging on window blur and visibilitychange hidden so streaming AI emoji keeps coloring and listeners stay balanced', () => {
    document.body.innerHTML = `
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message">
          <p id="p1">开始回答</p>
        </div>
      </main>
    `;
    const timeline = document.getElementById('timeline')!;
    const reply = document.getElementById('reply')!;
    const p1 = document.getElementById('p1')!;
    setElementRect(reply, makeRect(100, 80));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(hl.size).toBe(0);

    // Case 1: pointerdown inside window followed by window blur (no pointerup / pointercancel).
    document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    window.dispatchEvent(new Event('blur'));

    // Subsequent keyboard-triggered AI stream + programmatic auto-scroll must immediately restore emoji color.
    (p1.firstChild as Text).data = '开始回答 😂';
    harness.emitInsert({ source: 'ai', block: p1, node: p1.firstChild, text: ' 😂' });
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    jest.advanceTimersByTime(90);
    expect(rangeTexts(hl)).toEqual(['😂']);

    // Case 2: pointerdown followed by document visibilitychange -> hidden (no pointerup / blur).
    document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));

    (p1.firstChild as Text).data = '开始回答 😂 再来 🎉';
    harness.emitInsert({ source: 'ai', block: p1, node: p1.firstChild, text: ' 再来 🎉' });
    timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
    jest.advanceTimersByTime(90);
    expect(rangeTexts(hl)).toEqual(['😂', '🎉']);

    instance.dispose?.();
    harness.cleanupListeners();

    // Verify window (including blur) and document listeners are 100% balanced across 10 toggles.
    const docAdd = jest.spyOn(document, 'addEventListener');
    const docRemove = jest.spyOn(document, 'removeEventListener');
    const winAdd = jest.spyOn(window, 'addEventListener');
    const winRemove = jest.spyOn(window, 'removeEventListener');

    for (let i = 0; i < 10; i += 1) {
      const toggleHarness = makeContext({ on: undefined });
      const toggleInstance = rainbowText(toggleHarness.ctx);
      jest.advanceTimersByTime(50);
      toggleInstance.dispose?.();
    }

    expect(winAdd.mock.calls.filter(([type]) => type === 'blur')).toHaveLength(10);
    expect(winRemove.mock.calls.filter(([type]) => type === 'blur')).toHaveLength(10);
    expect(docRemove.mock.calls.length).toBe(docAdd.mock.calls.length);
    expect(winRemove.mock.calls.length).toBe(winAdd.mock.calls.length);
  });

  it('cleanly clears and restores emoji highlights across performance mode on -> off roundtrips and scope switches', async () => {
    document.body.innerHTML = `
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message">
          <h2>🚀 标题</h2>
          <p>😂 正文段落 🎉</p>
        </div>
      </main>
    `;
    setElementRect(document.getElementById('reply')!, makeRect(100, 120));

    const harness = makeContext({
      params: { colors: 'theme', strength: 42, angle: 135, scope: 'all' },
    });
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hl)).toEqual(['🚀', '😂', '🎉']);

    // 1) Enter performance mode via data-woodfish-perf + theme change (Codex/dsh path).
    document.documentElement.setAttribute('data-woodfish-perf', 'performance');
    harness.emitTheme();
    await Promise.resolve();
    jest.advanceTimersByTime(50);
    expect(hl.size).toBe(0);

    // Additional scan while in performance mode stays empty.
    harness.emitStreamEnd();
    jest.advanceTimersByTime(50);
    expect(hl.size).toBe(0);

    // 2) Exit performance mode -> cached text nodes must NOT block restoring emoji highlights.
    document.documentElement.removeAttribute('data-woodfish-perf');
    harness.emitTheme();
    await Promise.resolve();
    jest.advanceTimersByTime(50);
    expect(rangeTexts(hl)).toEqual(['🚀', '😂', '🎉']);

    // 3) Direct attribute toggle without calling emitTheme (MutationObserver path).
    document.documentElement.setAttribute('data-woodfish-perf', 'performance');
    await Promise.resolve();
    jest.advanceTimersByTime(50);
    expect(hl.size).toBe(0);

    document.documentElement.removeAttribute('data-woodfish-perf');
    await Promise.resolve();
    jest.advanceTimersByTime(50);
    expect(rangeTexts(hl)).toEqual(['🚀', '😂', '🎉']);

    // 4) Scope switch all -> headings -> all via update() evicts paragraph emojis and restores cleanly.
    (harness.ctx.params as Record<string, unknown>).scope = 'headings';
    instance.update?.();
    jest.advanceTimersByTime(50);
    expect(rangeTexts(hl)).toEqual(['🚀']);

    (harness.ctx.params as Record<string, unknown>).scope = 'all';
    instance.update?.();
    jest.advanceTimersByTime(50);
    expect(rangeTexts(hl)).toEqual(['🚀', '😂', '🎉']);

    instance.dispose?.();
    harness.cleanupListeners();
    document.documentElement.removeAttribute('data-woodfish-perf');
  });
});
