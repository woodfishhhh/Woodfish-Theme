import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { getCopy } from '../i18n/copy';
import { DEFAULT_LAB_STATE, HostId, normalizeLabState } from '../state/labState';
import { StageCanvasEffects } from '../stage/canvasEffects';
import { escapeHtml, renderHostStage } from '../stage/renderStage';
import { computeThemeSummary } from '../theme/themeJson';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '..');

interface MockElement {
  tagName: string;
  className: string;
  type?: string;
  title?: string;
  dataset: Record<string, string>;
  style: Record<string, string> & { setProperty: (k: string, v: string) => void };
  children: MockNode[];
  parentElement: MockElement | null;
  isConnected: boolean;
  classList: {
    add: (...names: string[]) => void;
    remove: (...names: string[]) => void;
    contains: (name: string) => boolean;
  };
  innerHTML: string;
  textContent: string;
  appendChild: <T extends MockNode>(child: T) => T;
  append: (...nodes: MockNode[]) => void;
  addEventListener: (type: string, fn: () => void) => void;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
  querySelector: (selector: string) => MockElement | null;
  querySelectorAll: (selector: string) => MockElement[];
  getBoundingClientRect: () => {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

interface MockTextNode {
  kind: 'text';
  data: string;
  parentElement: MockElement | null;
}

type MockNode = MockElement | MockTextNode;

function isMockElement(node: MockNode): node is MockElement {
  return !('kind' in node);
}

function createStageMockDom(): {
  mockDocument: {
    createElement: (tag: string) => MockElement;
    createTextNode: (text: string) => MockTextNode;
  };
  innerHtmlWrites: string[];
  allElements: MockElement[];
} {
  const innerHtmlWrites: string[] = [];
  const allElements: MockElement[] = [];

  const matchesSelector = (el: MockElement, selector: string): boolean => {
    const classes = selector
      .split('.')
      .filter(Boolean)
      .map((c) => c.trim());
    const elClasses = el.className.split(/\s+/).filter(Boolean);
    return classes.length > 0 && classes.every((c) => elClasses.includes(c));
  };

  const collectMatching = (root: MockElement, selector: string, out: MockElement[]): void => {
    for (const child of root.children) {
      if (!isMockElement(child)) continue;
      if (matchesSelector(child, selector)) out.push(child);
      collectMatching(child, selector, out);
    }
  };

  const createElement = (tag: string): MockElement => {
    let htmlValue = '';
    let textValue = '';
    const styleStore: Record<string, string> & { setProperty: (k: string, v: string) => void } = {
      setProperty(k: string, v: string): void {
        styleStore[k] = v;
      },
    };
    const el: MockElement = {
      tagName: tag.toUpperCase(),
      className: '',
      dataset: {},
      style: styleStore,
      children: [],
      parentElement: null,
      isConnected: true,
      classList: {
        add(...names: string[]): void {
          const set = new Set(el.className.split(/\s+/).filter(Boolean));
          for (const n of names) set.add(n);
          el.className = Array.from(set).join(' ');
        },
        remove(...names: string[]): void {
          const set = new Set(el.className.split(/\s+/).filter(Boolean));
          for (const n of names) set.delete(n);
          el.className = Array.from(set).join(' ');
        },
        contains(name: string): boolean {
          return el.className.split(/\s+/).includes(name);
        },
      },
      get innerHTML(): string {
        return htmlValue;
      },
      set innerHTML(val: string) {
        htmlValue = val;
        if (val.length > 0) innerHtmlWrites.push(val);
        el.children = [];
        // Support the terminal placeholder span lookup used by renderTerminalStage.
        if (val.includes('class="term-palette-label"')) {
          const placeholder = createElement('span');
          placeholder.className = 'term-palette-label';
          el.appendChild(placeholder);
        }
      },
      get textContent(): string {
        if (el.children.length === 0) return textValue;
        return el.children.map((c) => (isMockElement(c) ? c.textContent : c.data)).join('');
      },
      set textContent(val: string) {
        textValue = val;
        el.children = [];
      },
      appendChild<T extends MockNode>(child: T): T {
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      append(...nodes: MockNode[]): void {
        for (const n of nodes) el.appendChild(n);
      },
      addEventListener(): void {
        // No-op in headless unit test.
      },
      setAttribute(): void {
        // No-op in headless unit test.
      },
      removeAttribute(): void {
        // No-op in headless unit test.
      },
      querySelector(selector: string): MockElement | null {
        const matches: MockElement[] = [];
        collectMatching(el, selector, matches);
        return matches[0] ?? null;
      },
      querySelectorAll(selector: string): MockElement[] {
        const matches: MockElement[] = [];
        collectMatching(el, selector, matches);
        return matches;
      },
      getBoundingClientRect() {
        if (el.className.includes('single-code-pane')) {
          return { left: 100, top: 50, right: 700, bottom: 450, width: 600, height: 400 };
        }
        if (el.className.includes('wf-line-content')) {
          const rowIdx = Number(el.parentElement?.dataset.lineIndex ?? '0');
          const top = 60 + rowIdx * 22;
          return { left: 140, top, right: 520, bottom: top + 20, width: 380, height: 20 };
        }
        return { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 };
      },
    };
    allElements.push(el);
    return el;
  };

  return {
    mockDocument: {
      createElement,
      createTextNode(text: string): MockTextNode {
        return { kind: 'text', data: text, parentElement: null };
      },
    },
    innerHtmlWrites,
    allElements,
  };
}

describe('XSS boundary & renderStage/canvasEffects regressions', () => {
  it('escapes HTML tags, quotes, and entity payloads deterministically', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml('&lt;script&gt;&copy;"\'')).toBe(
      '&amp;lt;script&amp;gt;&amp;copy;&quot;&#39;'
    );

    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (raw) => {
        const escaped = escapeHtml(raw);
        expect(escaped).not.toMatch(/[<>"']/);
        expect(escaped).not.toMatch(/&(?!amp;|lt;|gt;|quot;|#39;)/);
      }),
      { numRuns: 200 }
    );
  });

  it('never interpolates untrusted palette.label or custom.name into innerHTML templates', () => {
    const renderStageSrc = fs.readFileSync(path.join(srcDir, 'stage/renderStage.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(srcDir, 'ui/app.ts'), 'utf8');

    expect(renderStageSrc).not.toMatch(/innerHTML\s*=\s*`[^`]*palette\.label/s);
    expect(renderStageSrc).not.toMatch(/innerHTML\s*=\s*`[^`]*custom\.name/s);
    expect(appSrc).not.toMatch(/innerHTML\s*=\s*`[^`]*custom\.name/s);
    expect(appSrc).not.toMatch(/innerHTML\s*=\s*`[^`]*palette\.label/s);
  });

  it('renders hostile palette.label payloads exclusively via textContent across all 4 hosts', () => {
    const payloads = ['<img src=x onerror=alert(1)>', '&lt;script&gt;&copy;"\''];
    const hosts: readonly HostId[] = ['vscode', 'terminal', 'codex', 'neovim'];
    const prevDocument = globalThis.document;
    const prevRaf = globalThis.requestAnimationFrame;

    try {
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: (cb: (t: number) => void): number => {
          cb(0);
          return 1;
        },
        configurable: true,
      });

      for (const payload of payloads) {
        for (const host of hosts) {
          const { mockDocument, innerHtmlWrites, allElements } = createStageMockDom();
          Object.defineProperty(globalThis, 'document', {
            value: mockDocument,
            configurable: true,
          });

          const state = normalizeLabState({ ...DEFAULT_LAB_STATE, theme: 'custom', host });
          const summary = computeThemeSummary(state);
          const hostileSummary = {
            ...summary,
            palette: { ...summary.palette, label: payload },
          };

          const root = mockDocument.createElement('div');
          renderHostStage(
            root as unknown as HTMLElement,
            state,
            hostileSummary,
            getCopy('zh'),
            () => undefined
          );

          for (const writtenHtml of innerHtmlWrites) {
            expect(writtenHtml).not.toContain(payload);
            expect(writtenHtml).not.toContain('onerror=alert(1)');
            expect(writtenHtml).not.toContain('&copy;');
          }

          const hasLiteralText = allElements.some((el) => el.textContent.includes(payload));
          expect(hasLiteralText).toBe(true);
        }
      }
    } finally {
      Object.defineProperty(globalThis, 'document', { value: prevDocument, configurable: true });
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: prevRaf,
        configurable: true,
      });
    }
  });

  it('positions the initial VS Code caret dynamically from the active code row', () => {
    const prevDocument = globalThis.document;
    const prevRaf = globalThis.requestAnimationFrame;
    const rafQueue: Array<(t: number) => void> = [];

    try {
      const { mockDocument } = createStageMockDom();
      Object.defineProperty(globalThis, 'document', { value: mockDocument, configurable: true });
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: (cb: (t: number) => void): number => {
          rafQueue.push(cb);
          return rafQueue.length;
        },
        configurable: true,
      });

      const state = normalizeLabState({ ...DEFAULT_LAB_STATE, host: 'vscode', compare: 'after' });
      const summary = computeThemeSummary(state);
      const root = mockDocument.createElement('div');
      const handles = renderHostStage(
        root as unknown as HTMLElement,
        state,
        summary,
        getCopy('zh'),
        () => undefined
      );

      expect(handles.caretEl).not.toBeNull();
      expect(handles.caretEl?.style.transform ?? '').not.toContain('268px');
      expect(rafQueue).toHaveLength(1);
      rafQueue[0](0);

      // Active row is idx 10 -> contentRect.top = 60 + 10 * 22 = 280, paneRect.top = 50 -> y = 230.0px
      // contentRect.right = 520, paneRect.left = 100 -> x = 422.0px
      expect(handles.caretEl?.style.transform).toBe('translate3d(422.0px, 230.0px, 0)');
      expect(handles.caretEl?.style.transition).toBe('none');
      expect(handles.caretEl?.style.opacity).toBe('1');
    } finally {
      Object.defineProperty(globalThis, 'document', { value: prevDocument, configurable: true });
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: prevRaf,
        configurable: true,
      });
    }
  });

  it('resumes streaming RAF on visibilitychange and cleans up listener on dispose', () => {
    const listeners = new Map<string, Set<() => void>>();
    let hidden = false;
    let rafCount = 0;
    const rafQueue: Array<(t: number) => void> = [];

    const prevDocument = globalThis.document;
    const prevWindow = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    const mockDoc = {
      get hidden(): boolean {
        return hidden;
      },
      addEventListener(type: string, fn: () => void): void {
        const set = listeners.get(type) ?? new Set<() => void>();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener(type: string, fn: () => void): void {
        listeners.get(type)?.delete(fn);
      },
    };

    try {
      Object.defineProperty(globalThis, 'document', { value: mockDoc, configurable: true });
      Object.defineProperty(globalThis, 'window', {
        value: { devicePixelRatio: 1 },
        configurable: true,
      });
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: (cb: (t: number) => void): number => {
          rafCount += 1;
          rafQueue.push(cb);
          return rafCount;
        },
        configurable: true,
      });
      Object.defineProperty(globalThis, 'cancelAnimationFrame', {
        value: (): void => undefined,
        configurable: true,
      });

      const fakeCanvas = {
        width: 100,
        height: 100,
        getContext: () => null,
        getBoundingClientRect: () => ({ width: 100, height: 100, left: 0, top: 0 }),
      } as unknown as HTMLCanvasElement;

      const fx = new StageCanvasEffects(fakeCanvas, {
        caretWidth: 6,
        trailLength: 12,
        trailStyle: 'block',
        trailColor: '#FFFFFF',
        particleColors: ['#EACD61'],
        particlesEnabled: true,
        revealStyle: 'fade',
        cursorGradient: 'linear-gradient(180deg, #EACD61, #EA618E)',
        reducedMotion: false,
      });

      const fakeHost = { isConnected: true } as unknown as HTMLElement;
      const fakeText = { data: '' } as unknown as Text;
      const fakeCursor = { style: {} } as unknown as HTMLElement;
      fx.bindStream(fakeHost, fakeText, fakeCursor, 'Streaming test text');

      // Simulate tab hidden during a scheduled RAF tick -> loop exits cleanly
      hidden = true;
      const pendingTick = rafQueue.pop();
      expect(pendingTick).toBeDefined();
      pendingTick?.(performance.now());
      const countWhileHidden = rafCount;

      // Return to tab -> visibilitychange must re-wake the RAF loop
      hidden = false;
      listeners.get('visibilitychange')?.forEach((fn) => fn());
      expect(rafCount).toBe(countWhileHidden + 1);

      // Paused stream must not re-wake when returning to tab
      fx.toggleStreamPause();
      hidden = true;
      rafQueue.pop()?.(performance.now());
      const countWhilePaused = rafCount;
      hidden = false;
      listeners.get('visibilitychange')?.forEach((fn) => fn());
      expect(rafCount).toBe(countWhilePaused);

      // Dispose removes listener cleanly
      fx.dispose();
      expect(listeners.get('visibilitychange')?.size ?? 0).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'document', { value: prevDocument, configurable: true });
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: prevRaf,
        configurable: true,
      });
      Object.defineProperty(globalThis, 'cancelAnimationFrame', {
        value: prevCancelRaf,
        configurable: true,
      });
    }
  });
});
