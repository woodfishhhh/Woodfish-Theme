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
  return [...highlight].map((range) => (range as Range).toString());
}

describe('rainbow-text emoji highlight preservation', () => {
  const originalCSS = (globalThis as Record<string, unknown>).CSS;
  const originalHighlight = (globalThis as Record<string, unknown>).Highlight;
  let highlightsMap: Map<string, MockHighlight>;

  beforeEach(() => {
    jest.useFakeTimers();
    highlightsMap = new Map();
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    (globalThis as Record<string, unknown>).CSS = { highlights: highlightsMap };
    (globalThis as Record<string, unknown>).Highlight = MockHighlight;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    (globalThis as Record<string, unknown>).CSS = originalCSS;
    (globalThis as Record<string, unknown>).Highlight = originalHighlight;
    document.body.innerHTML = '';
  });

  it('highlights RGI emojis in visible assistant replies and skips code, links, Dot user bubbles and offscreen replies', () => {
    document.body.innerHTML = `
      <aside data-sidebar-navigation-root><div id="side-item">Sidebar 😂</div></aside>
      <main data-app-action-timeline-scroll>
        <div id="visible-reply" data-markdown-text-style="assistant-message">
          <p>😂 先休息一下，然后继续 😂 🎉 👍🏽 👨‍👩‍👧‍👦 1️⃣ ❤️</p>
          <p><code>😂 code</code> <a href="#">🎉 link</a> <span class="katex">✨</span></p>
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
        <article class="message-row" data-dot-message="true">
          <div id="dot-reply" data-markdown-text-style="assistant-message"><p>🥳 Dot 回复</p></div>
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

    instance.dispose?.();
    harness.cleanupListeners();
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

    const createRangeSpy = jest.spyOn(document, 'createRange');
    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    const firstRanges = [...hl];
    expect(firstRanges).toHaveLength(1);
    expect(createRangeSpy).toHaveBeenCalledTimes(1);

    // Trigger another idle scan via streamEnd; unchanged text node must perform 0 Range recreations.
    harness.emitStreamEnd();
    jest.advanceTimersByTime(50);

    expect(createRangeSpy).toHaveBeenCalledTimes(1);
    expect([...hl]).toEqual(firstRanges);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('does zero work during sidebar updates and active scrolling, then scans visible replies after scroll settles', async () => {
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

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(rangeTexts(hl)).toEqual(['😂']);

    const walkerSpy = jest.spyOn(document, 'createTreeWalker');
    const rangeSpy = jest.spyOn(document, 'createRange');

    // 25 sidebar mutations must trigger 0 scans and 0 Range allocations.
    for (let i = 0; i < 25; i += 1) {
      sideLabel.textContent = `Thread updated ${i} 😂`;
      await Promise.resolve();
    }
    jest.advanceTimersByTime(500);
    expect(walkerSpy).toHaveBeenCalledTimes(0);
    expect(rangeSpy).toHaveBeenCalledTimes(0);

    // Simulate continuous scrolling with history replacement (20 rapid scroll ticks).
    for (let i = 0; i < 20; i += 1) {
      timeline.dispatchEvent(new Event('scroll', { bubbles: false }));
      if (i === 10) {
        r1.remove();
        setElementRect(r2, makeRect(120, 80));
        const r3 = document.createElement('div');
        r3.setAttribute('data-markdown-text-style', 'assistant-message');
        r3.innerHTML = '<p>✨ 新进视口</p>';
        setElementRect(r3, makeRect(240, 80));
        timeline.append(r3);
      }
      await Promise.resolve();
      jest.advanceTimersByTime(16);
    }

    // Strictly zero work during scrolling.
    expect(walkerSpy).toHaveBeenCalledTimes(0);
    expect(rangeSpy).toHaveBeenCalledTimes(0);

    // After scroll settles (>220ms) + idle tick, r1 is lazily pruned and r2/r3 are highlighted.
    jest.advanceTimersByTime(260);
    expect(rangeTexts(hl)).toEqual(['🎉', '✨']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('updates streaming AI text via ctx.onInsert and ignores user typing events', () => {
    document.body.innerHTML = `
      <main data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message">
          <p id="p1">先休息一下</p>
        </div>
      </main>
    `;
    const reply = document.getElementById('reply')!;
    const p1 = document.getElementById('p1')!;
    setElementRect(reply, makeRect(100, 80));

    const harness = makeContext();
    const instance = rainbowText(harness.ctx);
    jest.advanceTimersByTime(50);

    const hl = highlightsMap.get('woodfish-rainbow-emoji')!;
    expect(hl.size).toBe(0);

    // User typing in composer must be ignored.
    harness.emitInsert({ source: 'user', block: p1, node: p1.firstChild, text: '😂' });
    jest.advanceTimersByTime(100);
    expect(hl.size).toBe(0);

    // AI appends an emoji during streaming.
    (p1.firstChild as Text).data = '先休息一下 😂';
    harness.emitInsert({ source: 'ai', block: p1, node: p1.firstChild, text: ' 😂' });
    jest.advanceTimersByTime(100);
    expect(rangeTexts(hl)).toEqual(['😂']);

    // AI appends a second emoji in the same text node.
    (p1.firstChild as Text).data = '先休息一下 😂 然后继续 🎉';
    harness.emitInsert({ source: 'ai', block: p1, node: p1.firstChild, text: ' 然后继续 🎉' });
    jest.advanceTimersByTime(100);
    expect(rangeTexts(hl)).toEqual(['😂', '🎉']);

    instance.dispose?.();
    harness.cleanupListeners();
  });

  it('cleans up highlights, timers and listeners cleanly across repeated toggles', () => {
    document.body.innerHTML = `
      <main id="timeline" data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message"><p>😂 反复开关</p></div>
      </main>
    `;
    setElementRect(document.getElementById('reply')!, makeRect(100, 80));

    const addSpy = jest.spyOn(document, 'addEventListener');
    const removeSpy = jest.spyOn(document, 'removeEventListener');

    for (let i = 0; i < 10; i += 1) {
      const harness = makeContext({ on: undefined });
      const instance = rainbowText(harness.ctx);
      jest.advanceTimersByTime(50);
      expect(highlightsMap.get('woodfish-rainbow-emoji')?.size).toBe(1);
      instance.dispose?.();
      expect(highlightsMap.has('woodfish-rainbow-emoji')).toBe(false);
    }

    expect(addSpy.mock.calls.length).toBeGreaterThan(0);
    expect(removeSpy.mock.calls.length).toBe(addSpy.mock.calls.length);
  });

  it('degrades gracefully without throwing when CSS.highlights or Highlight is unsupported', () => {
    (globalThis as Record<string, unknown>).CSS = undefined;
    (globalThis as Record<string, unknown>).Highlight = undefined;

    document.body.innerHTML = `
      <main data-app-action-timeline-scroll>
        <div id="reply" data-markdown-text-style="assistant-message"><p>😂 降级测试</p></div>
      </main>
    `;
    setElementRect(document.getElementById('reply')!, makeRect(100, 80));

    const harness = makeContext();
    expect(() => {
      const instance = rainbowText(harness.ctx);
      jest.advanceTimersByTime(100);
      instance.update?.();
      instance.dispose?.();
    }).not.toThrow();
    expect(harness.getCss()).toContain('background-clip: text !important;');
    expect(harness.getCss()).not.toContain('::highlight(woodfish-rainbow-emoji)');
    harness.cleanupListeners();
  });
});
