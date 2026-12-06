import {
  ClipRect,
  EffectHostApi,
  EffectSource,
  EffectTheme,
  SHARED_EFFECT_LIB,
  readStringVariable,
  startEffectHost,
} from '@woodfish/renderer-runtime';
import { DEFAULT_CURSOR } from '@woodfish/theme-core';

const POLL_MS = 1500;
const TYPING_WINDOW_MS = 250;
const HEX = /#[0-9a-f]{6}\b/gi;
const RAINBOW_STR = DEFAULT_CURSOR.gradientStops.map((c) => c.toLowerCase()).join();

const workbench = (): Element => document.querySelector('.monaco-workbench') ?? document.body;

function vscodeTheme(): EffectTheme {
  const host = workbench();
  const style = getComputedStyle(host);
  const v = (n: string): string => style.getPropertyValue(n).trim();
  const light = host.classList.contains('vs') || host.classList.contains('hc-light');
  const root = getComputedStyle(document.documentElement);
  const cursorStops = root.getPropertyValue('--woodfish-cursor-gradient').match(HEX) ?? [];
  const tab = root.getPropertyValue('--woodfish-tab-border-gradient').match(HEX) ?? [];
  const own =
    cursorStops.length > 1 && cursorStops.join().toLowerCase() !== RAINBOW_STR ? cursorStops : null;
  const accent = v('--vscode-editorCursor-foreground') || v('--vscode-focusBorder') || '#61afea';
  const accent2 = v('--vscode-textLink-foreground') || accent;
  return {
    mode: light ? 'light' : 'dark',
    stops: own ?? (tab.length > 1 ? tab : cursorStops.length > 1 ? cursorStops : [accent, accent2]),
    accent,
    accent2,
    background: v('--vscode-editor-background') || (light ? '#ffffff' : '#1e1e1e'),
    foreground: v('--vscode-editor-foreground') || (light ? '#000000' : '#d4d4d4'),
    cursor: own,
  };
}

function typedText(e: KeyboardEvent): string | null {
  if ((e.ctrlKey && !e.altKey) || e.metaKey) return null;
  if (e.key === 'Enter') return '\n';
  if (e.key === 'Tab') return '\t';
  if (e.key === 'Process' || e.isComposing) return '　';
  return e.key.length === 1 ? e.key : null;
}

const editorClip = (editor: Element): ClipRect => {
  const r = (editor.querySelector('.overflow-guard') ?? editor).getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: Math.max(r.left, r.right),
    bottom: Math.max(r.top, r.bottom),
  };
};

export function watchMonaco(host: EffectHostApi): () => void {
  let editor: Element | null = null;
  let observer: MutationObserver | null = null;
  let frame = 0;
  let typed: { text: string; at: number } | null = null;
  let lastKey = '';
  let rate = 0;
  let rateAt = 0;

  const hide = (): void => {
    if (!lastKey) return;
    lastKey = '';
    host.caret({ x: 0, y: 0, width: 0, height: 0, source: 'user', visible: false });
  };

  const flush = (): void => {
    frame = 0;
    const layer = editor?.classList.contains('focused')
      ? editor.querySelector('.cursors-layer')
      : null;
    const cursor = layer
      ? ([...layer.querySelectorAll<HTMLElement>('.cursor')].find(
          (c) => c.style.display !== 'none' && c.style.visibility !== 'hidden'
        ) ?? null)
      : null;
    if (!editor || !cursor || !layer) return hide();
    const box = layer.getBoundingClientRect();
    const x = box.left + (Number.parseFloat(cursor.style.left) || 0);
    const y = box.top + (Number.parseFloat(cursor.style.top) || 0);
    const width = cursor.offsetWidth || Number.parseFloat(cursor.style.width) || 2;
    const height = cursor.offsetHeight || Number.parseFloat(cursor.style.height) || 18;
    const clip = editorClip(editor);
    const key = `${Math.round(x)},${Math.round(y)},${Math.round(clip.left)},${Math.round(clip.top)},${Math.round(clip.right)},${Math.round(clip.bottom)}`;
    if (key === lastKey) return;
    lastKey = key;
    const now = performance.now();
    if (typed && now - typed.at < TYPING_WINDOW_MS) {
      const sec = Math.max(0.016, (now - rateAt) / 1000);
      rate = rateAt === 0 ? typed.text.length / sec : rate * 0.7 + (typed.text.length / sec) * 0.3;
      rateAt = now;
      host.insert({
        x,
        y,
        height,
        text: typed.text,
        source: 'user',
        rate,
        rects: [],
        block: editor,
        node: null,
        start: 0,
      });
      typed = null;
    }
    host.caret({ owner: editor, x, y, width, height, source: 'user', visible: true, clip });
  };

  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(flush);
  };

  const follow = (event?: Event): void => {
    const target =
      event?.type === 'focusout' && 'relatedTarget' in event
        ? (event as FocusEvent).relatedTarget
        : document.activeElement;
    const next = target instanceof Element ? target.closest('.monaco-editor') : null;
    if (next !== editor) {
      observer?.disconnect();
      observer = typed = null;
      hide();
      lastKey = '';
      editor = next;
      const layer = editor?.querySelector('.cursors-layer');
      if (layer) {
        observer = new MutationObserver(schedule);
        observer.observe(layer, { attributes: true, childList: true, subtree: true });
      }
    }
    schedule();
  };

  const onKeyDown = (e: Event): void => {
    const kb = e as KeyboardEvent;
    if (!(kb.target instanceof Element) || !kb.target.closest('.monaco-editor')) return;
    const text = typedText(kb);
    if (text !== null) typed = { text, at: performance.now() };
  };

  const onPaste = (e: Event): void => {
    if (e.target instanceof Element && e.target.closest('.monaco-editor')) {
      typed = {
        text: (e as ClipboardEvent).clipboardData?.getData('text') || ' ',
        at: performance.now(),
      };
    }
  };

  const listeners: Array<[EventTarget, string, (e: Event) => void]> = [
    [document, 'focusin', follow],
    [document, 'focusout', follow],
    [document, 'keydown', onKeyDown],
    [document, 'paste', onPaste],
    [window, 'resize', schedule],
  ];
  for (const [t, type, fn] of listeners)
    t.addEventListener(type, fn, { capture: true, passive: true });
  follow();
  return () => {
    for (const [t, type, fn] of listeners) t.removeEventListener(type, fn, { capture: true });
    observer?.disconnect();
    if (frame !== 0) cancelAnimationFrame(frame);
  };
}

export function startEffectsPoller(run: () => Promise<void>, intervalMs = POLL_MS): () => void {
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let focused = document.hasFocus();
  let inFlight = false;
  let disposed = false;

  const isActive = (): boolean =>
    !document.hidden && document.visibilityState !== 'hidden' && focused;
  const clearTimer = (): void => {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
      timer = null;
    }
  };
  const scheduleNext = (): void => {
    if (disposed || timer !== null || inFlight || !isActive()) return;
    timer = globalThis.setTimeout(() => {
      timer = null;
      void poll();
    }, intervalMs);
  };
  const poll = async (): Promise<void> => {
    if (disposed || inFlight) return;
    clearTimer();
    inFlight = true;
    try {
      await run();
    } finally {
      inFlight = false;
    }
    scheduleNext();
  };
  const resume = (): void => {
    if (disposed || !isActive()) return clearTimer();
    if (inFlight) return;
    clearTimer();
    void poll();
  };
  const onFocus = (): void => {
    focused = true;
    resume();
  };
  const onBlur = (): void => {
    focused = false;
    clearTimer();
  };
  const onVis = (): void => (isActive() ? resume() : clearTimer());

  window.addEventListener('focus', onFocus);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVis);
  void poll();
  return () => {
    disposed = true;
    clearTimer();
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVis);
  };
}

export function startEffects(): (() => void) | void {
  const raw = readStringVariable('--woodfish-effects-url').replace(/^["']|["']$/g, '');
  const base = raw.startsWith('vscode-file://') && raw.endsWith('/') ? raw : null;
  if (!base) return;
  const host = startEffectHost({
    host: 'vscode',
    theme: vscodeTheme,
    selectors: { editorRoot: '.monaco-editor', editor: '.monaco-editor' },
    lib: SHARED_EFFECT_LIB,
    idPrefix: 'woodfish-fx-',
    reducedMotion: () => workbench().classList.contains('monaco-reduce-motion'),
    onError: (id, msg) => console.warn(`[Woodfish] 效果 ${id}：${msg}`),
    log: (id, msg) => console.warn(`[Woodfish] 效果 ${id}：${msg}`),
  });
  const typing = watchMonaco(host);
  const themeObserver = new MutationObserver(() => host.themeChanged());
  themeObserver.observe(workbench(), { attributes: true, attributeFilter: ['class'] });

  let version = '';
  let reload: unknown;
  let disposed = false;

  const stopPolling = startEffectsPoller(async () => {
    if (disposed) return;
    try {
      const res = await fetch(`${base}effects.json?t=${Date.now()}`, { cache: 'no-store' });
      const next = (await res.json()) as { hash?: unknown; reload?: unknown };
      if (disposed) return;
      const key = `${String(next.hash)}|${String(next.reload)}`;
      if (res.ok && key !== version) {
        const mod = (await import(`${base}effects.mjs?v=${encodeURIComponent(key)}`)) as {
          default?: unknown;
          userCss?: unknown;
        };
        if (disposed) return;
        if (next.reload !== reload) {
          host.apply([]);
          reload = next.reload;
        }
        host.setUserCss(typeof mod.userCss === 'string' ? mod.userCss : '');
        host.apply(Array.isArray(mod.default) ? (mod.default as EffectSource[]) : []);
        version = key;
      }
    } catch (error) {
      console.warn('[Woodfish] 加载效果失败', error);
    }
  }, POLL_MS);

  return () => {
    disposed = true;
    stopPolling();
    themeObserver.disconnect();
    typing();
    host.dispose();
  };
}
