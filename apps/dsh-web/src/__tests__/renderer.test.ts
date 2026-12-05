import {
  CaretEvent,
  EffectHostApi,
  EffectSource,
  StreamEndEvent,
} from '@woodfish/renderer-runtime';
import { EffectValues, normalizeEffectManifest } from '@woodfish/theme-core';
import { DSH_CONTROLLER_KEY, DshPersistedConfig } from '../protocol';
import { DEFAULT_DSH_PERSISTED_CONFIG } from '../settings';
import { DshOverlayController, startDshOverlay } from '../renderer';
import { DSH_EFFECT_SELECTORS, findStreamingReply, trackStreaming } from '../renderer/effects';
import { DshBackgroundClient } from '../client/backgrounds';
import { ConfigFormSnapshot, DshClientContext, SettingsPathOp } from '../client/dshClientTypes';
import { WoodfishClientRuntime } from '../client/runtime';

type Host = Record<string, unknown>;
const host = globalThis as unknown as Host;

function controller(): DshOverlayController | undefined {
  return host[DSH_CONTROLLER_KEY] as DshOverlayController | undefined;
}

function core(
  id: 'code-gradient' | 'background' | 'squircle-corners',
  enabled: boolean,
  params: Record<string, unknown> = {}
): EffectSource {
  const manifest = normalizeEffectManifest({
    name: id,
    hosts: ['dsh'],
    core: id,
    order: 100,
    ...(id === 'squircle-corners'
      ? {
          params: {
            scale: { type: 'number', default: 1.78, min: 1, max: 2.4, step: 0.02 },
            shape: {
              type: 'select',
              default: 'squircle',
              options: [
                { value: 'squircle', label: 'squircle' },
                { value: 'strong', label: 'strong' },
              ],
            },
            scanHardcoded: { type: 'boolean', default: true },
          },
        }
      : {}),
  });
  return {
    id,
    hash: id,
    manifest,
    values: { enabled, ...params } as EffectValues,
  };
}

/** A plugin effect that styles the active tab, the way the accent effect does. */
function plugin(name: string, order: number): EffectSource {
  return {
    id: name,
    hash: name,
    manifest: normalizeEffectManifest({
      name,
      hosts: ['dsh'],
      order,
      params: {
        width: { type: 'number', default: 6, min: 1, max: 16, step: 0.5 },
      },
    }),
    values: { enabled: true, width: 6 } as EffectValues,
    factory: (module) => {
      module.exports = (ctx: {
        host: string;
        params: EffectValues;
        style: (css: string) => void;
        selectors: Record<string, string>;
      }) => {
        const render = (): void => {
          ctx.style(
            `${ctx.selectors.activeTab}::after { content: "${ctx.host}"; width: ${String(ctx.params.width)}px; }`
          );
        };
        render();
        return { update: render };
      };
    },
  };
}

function page(): void {
  document.documentElement.setAttribute('data-ds-theme-source', 'system');
  document.body.setAttribute('data-ds-dark-theme', '');
  document.body.innerHTML = `
    <div id="root"><div data-slot="root"><div class="frame">
      <div data-conversation-tabs role="tablist"><button role="tab" aria-selected="true">对话</button></div>
      <div data-conversation-scroll>
        <div data-chat-flow>
          <div data-chat-flow-kind="assistant-step"><div id="reply"><p>写到一半</p></div></div>
        </div>
        <div data-composer-seat><div data-composer-card><div data-composer-input contenteditable="true"></div></div></div>
      </div>
    </div></div></div>`;
}

function styles(): string[] {
  return [...document.querySelectorAll('style[id^="woodfish-dsh-"]')].map((style) => style.id);
}

afterEach(() => {
  controller()?.dispose();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});

describe('dsh overlay', () => {
  it('runs dsh effects, mounts core features with live preview, and cleans up completely', () => {
    page();
    const overlay = startDshOverlay({}, [
      plugin('accent', 80),
      core('squircle-corners', true, { scale: 1.78, shape: 'squircle', scanHardcoded: true }),
      core('background', true),
      core('code-gradient', true),
    ]);
    expect(overlay.effects().map((effect) => [effect.id, effect.state])).toEqual([
      ['accent', 'running'],
      ['background', 'core'],
      ['code-gradient', 'core'],
      ['squircle-corners', 'core'],
    ]);
    expect(styles()).toEqual(
      expect.arrayContaining([
        'woodfish-dsh-palette',
        'woodfish-dsh-corners',
        'woodfish-dsh-background',
        'woodfish-dsh-code',
      ])
    );
    expect(document.documentElement.dataset.woodfishDsh).toBe('1.0.0');

    // Instant live preview updates both CSS and plugin parameters without full reload.
    overlay.previewEffect('squircle-corners', { scale: 2.1, shape: 'strong' });
    expect(document.getElementById('woodfish-dsh-corners')?.textContent).toContain(
      '--squircle-k: 2.1;'
    );
    expect(document.getElementById('woodfish-dsh-corners')?.textContent).toContain(
      'superellipse(2.4)'
    );

    overlay.previewEffect('accent', { width: 12 });
    expect(document.getElementById('woodfish-dsh-fx-accent-js')?.textContent).toContain(
      'width: 12px;'
    );

    overlay.setUserCss(':root { --woodfish-accent-width: 9px; }');
    expect(document.querySelector('style[data-woodfish-user-css]')?.textContent).toContain(
      '--woodfish-accent-width: 9px'
    );

    overlay.update({}, [plugin('accent', 80), core('background', false)]);
    expect(document.getElementById('woodfish-dsh-background')).toBeNull();

    overlay.dispose();
    expect(styles()).toEqual([]);
    expect(document.documentElement.dataset.woodfishDsh).toBeUndefined();
    expect(controller()).toBeUndefined();
  });

  it('does not rescan code tokens when adjusting unrelated sliders like squircle scale', () => {
    page();
    const block = document.createElement('div');
    block.setAttribute('data-code-block-content', '');
    block.innerHTML =
      '<pre class="shiki"><span class="line"><span style="color: rgb(255, 46, 151)">const</span></span></pre>';
    document.body.append(block);

    const overlay = startDshOverlay({}, [
      core('squircle-corners', true, { scale: 1.78, shape: 'squircle', scanHardcoded: false }),
      core('code-gradient', true),
    ]);
    const queryAllSpy = jest.spyOn(document, 'querySelectorAll');

    overlay.previewEffect('squircle-corners', { scale: 2.0 });
    overlay.previewEffect('squircle-corners', { shape: 'strong' });
    const tokenScans = queryAllSpy.mock.calls.filter(([selector]) =>
      String(selector).includes('pre.shiki')
    );
    expect(tokenScans).toHaveLength(0);

    // Switching palette actually triggers a code engine refresh.
    overlay.update({ palette: { dark: 'dracula', light: 'light' } });
    const afterPaletteScans = queryAllSpy.mock.calls.filter(([selector]) =>
      String(selector).includes('pre.shiki')
    );
    expect(afterPaletteScans.length).toBeGreaterThan(0);
    queryAllSpy.mockRestore();
  });

  it('uses wrapped :is() selectors for multi-entry groups', () => {
    expect(DSH_EFFECT_SELECTORS.activeTab.startsWith(':is(')).toBe(true);
  });

  it('preserves colored emoji with rainbow-text using live DSH_EFFECT_SELECTORS including unselected tab switch', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rainbowText = require('../../../../packages/effects/builtin/rainbow-text/effect.js') as (
      ctx: Record<string, unknown>
    ) => { dispose?: () => void };

    class MockHighlight extends Set<AbstractRange> {}
    const origCss = host.CSS;
    const origHighlight = host.Highlight;
    const origStaticRange = host.StaticRange;
    const highlights = new Map<string, MockHighlight>();
    host.CSS = { highlights };
    host.Highlight = MockHighlight;
    host.StaticRange = class MockStaticRange {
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
    };

    jest.useFakeTimers();
    try {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
      document.body.innerHTML = `
        <div data-conversation-tabs role="tablist">
          <button id="dsh-tab-chat" role="tab" aria-selected="false">对话</button>
          <button id="dsh-tab-trace" role="tab" aria-selected="true">轨迹</button>
        </div>
        <div data-chat-flow>
          <div id="dsh-reply" data-chat-flow-kind="assistant-step">
            <p>🎉 dsh 正文 <code>😂 代码忽略</code></p>
          </div>
        </div>
      `;
      const reply = document.getElementById('dsh-reply')!;
      const makeRect = (top: number, height: number, width = 400): DOMRect => ({
        x: 0,
        y: top,
        left: 0,
        top,
        right: width,
        bottom: top + height,
        width,
        height,
        toJSON: () => ({}),
      });
      Object.defineProperty(reply, 'getBoundingClientRect', {
        configurable: true,
        value: () => makeRect(0, 0, 0),
      });

      let css = '';
      const instance = rainbowText({
        params: { colors: 'theme', strength: 42, angle: 135 },
        rainbow: ['#ff2d95', '#00ffff'],
        theme: () => ({
          mode: 'dark',
          stops: ['#ff2d95', '#00ffff'],
          foreground: '#fafafa',
          reply: 'linear-gradient(135deg, #f38ba8, #89b4fa)',
        }),
        selectors: DSH_EFFECT_SELECTORS,
        onTheme: () => undefined,
        style: (next: string) => {
          css = next;
        },
      });
      jest.advanceTimersByTime(50);

      expect(css).toContain('::highlight(woodfish-rainbow-emoji)');
      const hl = highlights.get('woodfish-rainbow-emoji')!;
      expect(hl.size).toBe(0);

      // Click unselected "对话" tab (aria-selected="false") and reveal reply.
      const chatTab = document.getElementById('dsh-tab-chat')!;
      chatTab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      chatTab.setAttribute('aria-selected', 'true');
      Object.defineProperty(reply, 'getBoundingClientRect', {
        configurable: true,
        value: () => makeRect(100, 80),
      });

      jest.advanceTimersByTime(280);
      const texts = [...hl].map((r) =>
        ((r.startContainer as Text).data ?? '').slice(r.startOffset, r.endOffset)
      );
      expect(texts).toEqual(['🎉']);

      instance.dispose?.();
      expect(highlights.has('woodfish-rainbow-emoji')).toBe(false);
    } finally {
      jest.useRealTimers();
      host.CSS = origCss;
      host.Highlight = origHighlight;
      host.StaticRange = origStaticRange;
    }
  });
});

describe('dsh streaming', () => {
  function sink(): EffectHostApi & { carets: CaretEvent[]; ends: StreamEndEvent[] } {
    const carets: CaretEvent[] = [];
    const ends: StreamEndEvent[] = [];
    return {
      carets,
      ends,
      caret: (event: CaretEvent) => carets.push(event),
      streamEnd: (event: StreamEndEvent) => ends.push(event),
      insert: () => undefined,
    } as unknown as EffectHostApi & { carets: CaretEvent[]; ends: StreamEndEvent[] };
  }

  it('follows the reply dsh marks as streaming and ends when the mark goes', async () => {
    page();
    const reply = document.getElementById('reply') as HTMLElement;
    reply.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
    expect(findStreamingReply()).toBeNull();
    reply.setAttribute('data-streaming', 'true');
    expect(findStreamingReply()).toBe(reply);

    const effectSink = sink();
    const stop = trackStreaming(effectSink);
    reply.removeAttribute('data-streaming');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(effectSink.ends).toEqual([{ source: 'ai' }]);
    expect(effectSink.carets.at(-1)?.visible).toBe(false);
    stop();
  });

  it('pauses 400ms polling while hidden and catches up immediately on visibilitychange', () => {
    jest.useFakeTimers();
    page();
    const reply = document.getElementById('reply') as HTMLElement;
    reply.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
    reply.setAttribute('data-streaming', 'true');

    const hiddenDesc = Object.getOwnPropertyDescriptor(document, 'hidden');
    const visDesc = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    });

    const effectSink = sink();
    const stop = trackStreaming(effectSink);
    try {
      const queryAllSpy = jest.spyOn(document, 'querySelectorAll');
      hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersByTime(2000);
      expect(queryAllSpy).toHaveBeenCalledTimes(0);

      reply.removeAttribute('data-streaming');
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(effectSink.ends).toEqual([{ source: 'ai' }]);
    } finally {
      stop();
      jest.useRealTimers();
      jest.restoreAllMocks();
      if (hiddenDesc) Object.defineProperty(document, 'hidden', hiddenDesc);
      else Reflect.deleteProperty(document, 'hidden');
      if (visDesc) Object.defineProperty(document, 'visibilityState', visDesc);
      else Reflect.deleteProperty(document, 'visibilityState');
    }
  });
});

describe('WoodfishClientRuntime', () => {
  function setup() {
    page();
    let persisted: DshPersistedConfig = { ...DEFAULT_DSH_PERSISTED_CONFIG };
    const formListeners = new Set<() => void>();
    const mutations: SettingsPathOp[][] = [];
    const behavior = jest.fn<Promise<boolean>, []>().mockResolvedValue(true);
    const themeOverrides: Array<Record<string, { light: string; dark: string }>> = [];
    let appearance: 'light' | 'dark' | 'system' = 'dark';

    const ctx: DshClientContext = {
      slots: {
        inject: () => undefined,
        register: () => () => undefined,
      },
      configForms: {
        get: <T>() => ({
          getSnapshot: () =>
            ({
              status: 'ready',
              value: persisted as unknown as T,
              revision: 1,
              writable: true,
            }) as ConfigFormSnapshot<T>,
          subscribe: (listener) => {
            formListeners.add(listener);
            return () => formListeners.delete(listener);
          },
          set: async (field, value) => {
            persisted = { ...persisted, [field]: value as string };
            return true;
          },
          mutate: async (ops) => {
            mutations.push([...ops]);
            if (!(await behavior())) return false;
            const next = { ...persisted } as Record<string, string>;
            for (const op of ops) {
              if (op.op === 'set' && op.path.length === 1) {
                next[op.path[0]] = String(op.value ?? '');
              }
            }
            persisted = next as unknown as DshPersistedConfig;
            return true;
          },
        }),
      },
      theme: {
        getTheme: () => ({
          preference: appearance,
          active: {
            id: appearance === 'light' ? 'light' : 'dark',
            colorScheme: appearance === 'light' ? 'light' : 'dark',
          },
          revision: 1,
        }),
        setTheme: (id) => {
          appearance = id as 'light' | 'dark' | 'system';
        },
        overrideTokens: (_source, tokens) => {
          themeOverrides.push(tokens);
          return () => undefined;
        },
      },
      effect: () => undefined,
      on: () => () => undefined,
    };

    const backgrounds: DshBackgroundClient = {
      load: () => Promise.reject(new Error('unused')),
      list: async () => [],
      upload: () => Promise.reject(new Error('unused')),
      remove: async () => undefined,
    };

    const runtime = new WoodfishClientRuntime(
      ctx,
      [
        plugin('accent', 80),
        core('squircle-corners', true, { scale: 1.78, shape: 'squircle', scanHardcoded: true }),
      ],
      backgrounds
    );

    return {
      runtime,
      mutations,
      themeOverrides,
      behavior,
      saved: () => persisted,
      notify: () => formListeners.forEach((listener) => listener()),
    };
  }

  it.each(['false', 'exception'])(
    'retains the draft and stops after one failed mutation (%s)',
    async (failure) => {
      const { runtime, behavior, saved, notify } = setup();
      if (failure === 'false') behavior.mockResolvedValueOnce(false);
      else behavior.mockRejectedValueOnce(new Error('保存失败'));
      runtime.setUserCss('/* draft */', true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      notify();
      expect(behavior).toHaveBeenCalledTimes(1);
      expect(runtime.getSnapshot()).toMatchObject({
        saveState: 'error',
        settings: { userCss: '/* draft */' },
      });
      runtime.setUserCss('/* next */', true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(behavior).toHaveBeenCalledTimes(2);
      expect(saved().userCss).toBe('/* next */');
      expect(runtime.getSnapshot().saveState).toBe('saved');
      runtime.dispose();
    }
  );

  it('retries the preserved draft after a failed save', async () => {
    const { runtime, behavior, saved } = setup();
    behavior.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    runtime.setUserCss('/* draft */', true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runtime.getSnapshot().saveState).toBe('error');
    runtime.retryPersist();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(behavior).toHaveBeenCalledTimes(2);
    expect(saved().userCss).toBe('/* draft */');
    expect(runtime.getSnapshot().saveState).toBe('saved');
    runtime.dispose();
  });

  it('persists a same-tick edit following an immediate no-op', async () => {
    const { runtime, behavior, saved } = setup();
    runtime.setUserCss('', true);
    runtime.setUserCss('/* next */', true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(behavior).toHaveBeenCalledTimes(1);
    expect(saved().userCss).toBe('/* next */');
    runtime.dispose();
  });

  it('applies changes live, syncs ThemeRuntime overrides, and persists through ConfigForm', async () => {
    const { runtime, mutations, themeOverrides, behavior, saved } = setup();
    runtime.setPalette('dark', 'dracula');
    runtime.setEffectParam('squircle-corners', { scale: 2.05, shape: 'strong' }, true);
    runtime.setUserCss(':root { --woodfish-accent-width: 11px; }', true);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(saved().paletteDark).toBe('dracula');
    expect(JSON.parse(saved().effectsJson)).toEqual({
      'squircle-corners': { scale: 2.05, shape: 'strong' },
    });
    expect(saved().userCss).toBe(':root { --woodfish-accent-width: 11px; }');
    expect(themeOverrides.at(-1)?.['--woodfish-theme-sync']?.dark).toBe('dracula');
    expect(mutations.length).toBeGreaterThanOrEqual(2);

    runtime.resetEffect('squircle-corners');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(JSON.parse(saved().effectsJson)).toEqual({});

    let releaseMutation: () => void = () => undefined;
    behavior.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          releaseMutation = () => resolve(true);
        })
    );
    runtime.setUserCss('/* change */', true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    runtime.setUserCss('', true);
    runtime.setPalette('dark', 'dracula');
    runtime.setPalette('dark', 'nord');
    releaseMutation();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saved().userCss).toBe('');
    expect(saved().paletteDark).toBe('nord');
    expect(JSON.parse(saved().effectsJson)).toEqual({});

    runtime.dispose();
  });
});
