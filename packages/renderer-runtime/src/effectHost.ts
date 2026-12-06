import {
  DEFAULT_CURSOR_GRADIENT_STOPS,
  EffectHost as EffectHostName,
  EffectManifest,
  EffectValues,
  effectCssVariables,
  effectValuesFromCss,
  normalizeEffectValues,
  patchEffectValues,
} from '@woodfish/theme-core';
import { createStyleManager } from './styleManager';

export interface EffectTheme {
  mode: 'dark' | 'light';
  stops: string[];
  accent: string;
  accent2: string;
  background: string;
  foreground: string;
  [extra: string]: unknown;
}

export interface ClipRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface InsertEvent {
  x: number;
  y: number;
  height: number;
  text: string;
  source: 'user' | 'ai';
  rate: number;
  rects: DOMRect[];
  block: Element | null;
  node: Text | null;
  start: number;
}

export interface CaretEvent {
  owner?: Element;
  x: number;
  y: number;
  width: number;
  height: number;
  source: 'user' | 'ai';
  visible: boolean;
  clip?: ClipRect;
}

export interface StreamEndEvent {
  source: 'ai';
}

export type EffectFactory = (module: { exports: unknown }, exports: unknown) => void;

export interface EffectSource {
  id: string;
  manifest: EffectManifest;
  values: EffectValues;
  hash: string;
  factory?: EffectFactory;
  css?: string;
  error?: string;
}

export type EffectState = 'running' | 'off' | 'failed' | 'core';

export interface EffectStatus {
  id: string;
  manifest: EffectManifest;
  values: EffectValues;
  state: EffectState;
  error?: string;
  overrides: string[];
}

export type Painter = (g: CanvasRenderingContext2D, now: number, dt: number) => boolean | void;

export interface EffectContext {
  id: string;
  host: EffectHostName;
  readonly params: EffectValues;
  theme(): EffectTheme;
  rainbow: readonly string[];
  selectors: Readonly<Record<string, string>>;
  lib: Readonly<Record<string, unknown>>;
  onInsert(handler: (event: InsertEvent) => void): void;
  onCaret(handler: (event: CaretEvent) => void): void;
  onStreamEnd(handler: (event: StreamEndEvent) => void): void;
  onTheme(handler: () => void): void;
  painter(fn: Painter, canvas?: HTMLCanvasElement): { wake(): void };
  readonly layer: HTMLElement;
  style(css: string): void;
  on(
    target: EventTarget,
    type: string,
    listener: (event: Event) => void,
    options?: AddEventListenerOptions
  ): void;
  later(ms: number, fn: () => void): () => void;
  simplified(): boolean;
  reducedMotion(): boolean;
  log(message: string): void;
}

export interface EffectInstance {
  update?: (values: EffectValues) => void;
  dispose?: () => void;
}

export interface EffectHostOptions {
  host: EffectHostName;
  theme: () => EffectTheme;
  selectors?: Readonly<Record<string, string>>;
  lib?: Readonly<Record<string, unknown>>;
  idPrefix: string;
  nodeAttributes?: Readonly<Record<string, string>>;
  reducedMotion?: () => boolean;
  core?: (name: string, values: EffectValues | null) => void;
  onError?: (id: string, message: string) => void;
  log?: (id: string, message: string) => void;
}

export interface EffectHostApi {
  apply(sources: readonly EffectSource[]): void;
  preview(id: string, patch: unknown): EffectValues | null;
  insert(event: InsertEvent): void;
  caret(event: CaretEvent): void;
  streamEnd(event: StreamEndEvent): void;
  themeChanged(): void;
  setUserCss(css: string): void;
  status(): EffectStatus[];
  dispose(): void;
}

const MAX_ERRORS = 3;
const LAYER_Z_INDEX = '2147483000';
const PAUSED_ATTRIBUTE = 'data-woodfish-paused';

interface Running {
  source: EffectSource;
  values: EffectValues;
  instance: EffectInstance;
  handlers: {
    insert: Array<(event: InsertEvent) => void>;
    caret: Array<(event: CaretEvent) => void>;
    streamEnd: Array<(event: StreamEndEvent) => void>;
    theme: Array<() => void>;
  };
  painters: Set<PainterEntry>;
  cleanups: Array<() => void>;
  errors: number;
  stopped: boolean;
}

interface PainterEntry {
  fn: Painter;
  canvas?: HTMLCanvasElement;
  painted?: boolean;
  awake: boolean;
  owner: Running;
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const sameValues = (a: EffectValues, b: EffectValues): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};

export function startEffectHost(options: EffectHostOptions): EffectHostApi {
  const styles = createStyleManager({
    idPrefix: options.idPrefix,
    nodeAttributes: options.nodeAttributes,
    container: () => document.head ?? document.documentElement,
  });
  const sources = new Map<string, EffectSource>();
  const running = new Map<string, Running>();
  const failures = new Map<string, string>();
  const painters = new Set<PainterEntry>();
  const coreValues = new Map<string, EffectValues | null>();
  const motionQuery =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let userStyle: HTMLStyleElement | null = null;
  let layer: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let graphics: CanvasRenderingContext2D | null = null;
  let frame = 0;
  let lastFrame = 0;
  let painted = false;
  let themeCache: EffectTheme | null = null;
  let disposed = false;

  const reducedMotion = (): boolean =>
    Boolean(motionQuery?.matches) || Boolean(options.reducedMotion?.());
  const active = (): boolean => document.visibilityState !== 'hidden' && document.hasFocus();
  const theme = (): EffectTheme => (themeCache ??= options.theme());

  function ensureLayer(): HTMLElement {
    if (layer?.isConnected) return layer;
    layer = document.createElement('div');
    layer.setAttribute('data-woodfish-effects-layer', 'true');
    layer.setAttribute('aria-hidden', 'true');
    for (const [k, v] of Object.entries(options.nodeAttributes ?? {})) layer.setAttribute(k, v);
    layer.style.cssText = `position:fixed;inset:0;z-index:${LAYER_Z_INDEX};pointer-events:none;overflow:hidden;contain:strict;`;
    (document.body ?? document.documentElement).append(layer);
    return layer;
  }

  function resize(): void {
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(innerWidth * ratio));
    canvas.height = Math.max(1, Math.round(innerHeight * ratio));
    painted = true;
    schedule();
  }

  function ensureCanvas(): CanvasRenderingContext2D | null {
    if (graphics && canvas?.isConnected) return graphics;
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;';
    ensureLayer().append(canvas);
    graphics = canvas.getContext('2d');
    resize();
    return graphics;
  }

  function clear(): void {
    for (const entry of painters) {
      if (entry.painted && entry.canvas) {
        const g = entry.canvas.getContext('2d');
        g?.setTransform(1, 0, 0, 1, 0, 0);
        g?.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
        entry.painted = false;
      }
    }
    if (graphics && canvas && painted) {
      graphics.setTransform(1, 0, 0, 1, 0, 0);
      graphics.clearRect(0, 0, canvas.width, canvas.height);
      painted = false;
    }
  }

  function schedule(): void {
    if (frame === 0 && !disposed && active()) frame = requestAnimationFrame(loop);
  }

  function loop(): void {
    frame = 0;
    if (!active()) return clear();
    const now = performance.now();
    const dt = Math.min(64, now - lastFrame || 16.7);
    lastFrame = now;
    clear();
    const ratio = window.devicePixelRatio || 1;
    let busy = false;
    for (const entry of painters) {
      if (!entry.awake || entry.owner.stopped) continue;
      const g = entry.canvas ? entry.canvas.getContext('2d') : ensureCanvas();
      if (!g) continue;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.save();
      let keep = false;
      try {
        keep = entry.fn(g, now, dt) !== false;
      } catch (err) {
        report(entry.owner, err);
      }
      g.restore();
      if (entry.canvas) entry.painted = true;
      else painted = true;
      entry.awake = keep;
      busy = true;
    }
    if (busy || painted) schedule();
  }

  function onFocusChange(): void {
    document.documentElement.toggleAttribute(PAUSED_ATTRIBUTE, !active());
    if (active()) {
      lastFrame = performance.now();
      schedule();
    } else {
      if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      clear();
    }
  }

  document.documentElement.toggleAttribute(PAUSED_ATTRIBUTE, !active());
  window.addEventListener('resize', resize);
  window.addEventListener('focus', onFocusChange);
  window.addEventListener('blur', onFocusChange);
  document.addEventListener('visibilitychange', onFocusChange);

  function report(owner: Running, err: unknown): void {
    owner.errors += 1;
    const text = msg(err);
    options.log?.(owner.source.id, text);
    if (owner.errors >= MAX_ERRORS) fail(owner.source.id, `运行出错：${text}`);
  }

  function fail(id: string, text: string): void {
    stop(id);
    failures.set(id, text);
    options.onError?.(id, text);
  }

  function guard<A extends unknown[]>(
    owner: Running,
    fn: (...args: A) => void
  ): (...args: A) => void {
    return (...args: A): void => {
      if (owner.stopped) return;
      try {
        fn(...args);
      } catch (err) {
        report(owner, err);
      }
    };
  }

  function mountCss(source: EffectSource): void {
    const vars = effectCssVariables(source.id, source.manifest, source.values);
    styles.upsert(`${source.id}-vars`, vars.length ? `:root {\n  ${vars.join('\n  ')}\n}` : '');
    styles.upsert(`${source.id}-css`, source.css ?? '');
  }

  function effective(source: EffectSource): EffectValues {
    const style = getComputedStyle(document.documentElement);
    const fromCss = effectValuesFromCss(source.id, source.manifest, (n) =>
      style.getPropertyValue(n)
    );
    const values = { ...source.values, ...fromCss };
    return sameValues(values, source.values) ? source.values : values;
  }

  function unmountCss(id: string): void {
    styles.remove(`${id}-vars`);
    styles.remove(`${id}-css`);
    styles.remove(`${id}-js`);
  }

  function createContext(owner: Running): EffectContext {
    const { source } = owner;
    return {
      id: source.id,
      host: options.host,
      get params(): EffectValues {
        return owner.values;
      },
      theme,
      rainbow: DEFAULT_CURSOR_GRADIENT_STOPS,
      selectors: options.selectors ?? {},
      lib: options.lib ?? {},
      onInsert: (h) => owner.handlers.insert.push(guard(owner, h)),
      onCaret: (h) => owner.handlers.caret.push(guard(owner, h)),
      onStreamEnd: (h) => owner.handlers.streamEnd.push(guard(owner, h)),
      onTheme: (h) => owner.handlers.theme.push(guard(owner, h)),
      painter(fn, localCanvas): { wake(): void } {
        const entry: PainterEntry = { fn, canvas: localCanvas, awake: false, owner };
        painters.add(entry);
        owner.painters.add(entry);
        return {
          wake(): void {
            if (!owner.stopped) {
              entry.awake = true;
              schedule();
            }
          },
        };
      },
      get layer(): HTMLElement {
        return ensureLayer();
      },
      style: (css): void => styles.upsert(`${source.id}-js`, css),
      on(target, type, listener, listenerOptions): void {
        const wrapped = guard(owner, listener);
        target.addEventListener(type, wrapped, listenerOptions);
        owner.cleanups.push(() => target.removeEventListener(type, wrapped, listenerOptions));
      },
      later(ms, fn): () => void {
        const timer = globalThis.setTimeout(guard(owner, fn), ms);
        const cancel = (): void => globalThis.clearTimeout(timer);
        owner.cleanups.push(cancel);
        return cancel;
      },
      simplified: () => reducedMotion() || !active(),
      reducedMotion,
      log: (text) => options.log?.(source.id, text),
    };
  }

  function start(source: EffectSource): void {
    failures.delete(source.id);
    mountCss(source);
    const owner: Running = {
      source,
      values: effective(source),
      instance: {},
      handlers: { insert: [], caret: [], streamEnd: [], theme: [] },
      painters: new Set(),
      cleanups: [],
      errors: 0,
      stopped: false,
    };
    const ctx = createContext(owner);
    running.set(source.id, owner);
    if (!source.factory) return;
    try {
      const mod: { exports: unknown } = { exports: {} };
      source.factory(mod, mod.exports);
      if (typeof mod.exports !== 'function') {
        throw new Error('effect.js 需要 module.exports = function (ctx) { … }');
      }
      const res: unknown = (mod.exports as (c: EffectContext) => unknown)(ctx);
      owner.instance = res !== null && typeof res === 'object' ? res : {};
    } catch (err) {
      fail(source.id, `启动失败：${msg(err)}`);
    }
  }

  function stop(id: string): void {
    const owner = running.get(id);
    running.delete(id);
    unmountCss(id);
    if (!owner) return;
    owner.stopped = true;
    for (const e of owner.painters) painters.delete(e);
    for (const cleanup of owner.cleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // Keep stopping.
      }
    }
    try {
      owner.instance.dispose?.();
    } catch (err) {
      options.log?.(id, `停止时出错：${msg(err)}`);
    }
    painted = true;
    schedule();
  }

  function update(owner: Running, source: EffectSource): void {
    owner.source = source;
    mountCss(source);
    const values = effective(source);
    if (sameValues(owner.values, values)) return;
    owner.values = values;
    if (!owner.instance.update) {
      stop(source.id);
      start(source);
      return;
    }
    try {
      owner.instance.update(values);
    } catch (err) {
      fail(source.id, `更新参数失败：${msg(err)}`);
    }
  }

  function applyOne(source: EffectSource): void {
    const owner = running.get(source.id);
    if (source.error || !source.manifest.hosts.includes(options.host)) {
      if (owner) stop(source.id);
      return;
    }
    if (source.manifest.core) {
      if (source.values.enabled) mountCss(source);
      else unmountCss(source.id);
      const values = source.values.enabled ? effective(source) : null;
      coreValues.set(source.id, values);
      options.core?.(source.manifest.core, values);
      return;
    }
    if (!source.values.enabled) {
      if (owner) stop(source.id);
      failures.delete(source.id);
      return;
    }
    if (owner && owner.source.hash === source.hash && !failures.has(source.id)) {
      update(owner, source);
      return;
    }
    if (owner) stop(source.id);
    if (failures.has(source.id) && !owner && sources.get(source.id)?.hash === source.hash) return;
    start(source);
  }

  function recheck(): void {
    for (const owner of [...running.values()]) update(owner, owner.source);
    for (const source of sources.values()) {
      const prev = coreValues.get(source.id);
      if (!source.manifest.core || !prev) continue;
      const values = effective(source);
      if (!sameValues(prev, values)) {
        coreValues.set(source.id, values);
        options.core?.(source.manifest.core, values);
      }
    }
  }

  return {
    apply(next): void {
      if (disposed) return;
      const seen = new Set<string>();
      for (const source of next) {
        if (seen.has(source.id)) continue;
        seen.add(source.id);
        const prev = sources.get(source.id);
        if (prev && prev.hash !== source.hash) failures.delete(source.id);
        applyOne(source);
        sources.set(source.id, source);
      }
      for (const [id, source] of [...sources]) {
        if (!seen.has(id)) {
          sources.delete(id);
          failures.delete(id);
          if (source.manifest.core) options.core?.(source.manifest.core, null);
          stop(id);
        }
      }
    },
    preview(id, patch): EffectValues | null {
      const source = sources.get(id);
      if (!source || disposed) return null;
      const values = patchEffectValues(source.manifest, source.values, patch);
      const next = { ...source, values };
      if (failures.has(id) && values.enabled !== source.values.enabled) failures.delete(id);
      sources.set(id, next);
      applyOne(next);
      return values;
    },
    insert(e): void {
      for (const o of [...running.values()]) for (const h of o.handlers.insert) h(e);
    },
    caret(e): void {
      for (const o of [...running.values()]) for (const h of o.handlers.caret) h(e);
    },
    streamEnd(e): void {
      for (const o of [...running.values()]) for (const h of o.handlers.streamEnd) h(e);
    },
    themeChanged(): void {
      themeCache = null;
      recheck();
      for (const o of [...running.values()]) for (const h of o.handlers.theme) h();
    },
    setUserCss(css): void {
      if (disposed) return;
      if (css.trim() === '') {
        userStyle?.remove();
        userStyle = null;
      } else {
        if (!userStyle) {
          userStyle = document.createElement('style');
          userStyle.setAttribute('data-woodfish-user-css', '');
          for (const [k, v] of Object.entries(options.nodeAttributes ?? {})) {
            userStyle.setAttribute(k, v);
          }
        }
        if (userStyle.textContent !== css) userStyle.textContent = css;
        const parent = document.body ?? document.documentElement;
        if (userStyle.parentNode !== parent) parent.append(userStyle);
      }
      recheck();
    },
    status(): EffectStatus[] {
      return [...sources.values()]
        .filter((s) => s.error || s.manifest.hosts.includes(options.host))
        .map((s): EffectStatus => {
          const error = s.error ?? failures.get(s.id);
          const vals = s.manifest.core ? coreValues.get(s.id) : running.get(s.id)?.values;
          const state: EffectState = error
            ? 'failed'
            : s.manifest.core
              ? 'core'
              : running.has(s.id)
                ? 'running'
                : 'off';
          return {
            id: s.id,
            manifest: s.manifest,
            values: normalizeEffectValues(s.manifest, s.values),
            state,
            ...(error ? { error } : {}),
            overrides: vals ? Object.keys(vals).filter((k) => vals[k] !== s.values[k]) : [],
          };
        })
        .sort((a, b) => a.manifest.order - b.manifest.order || a.id.localeCompare(b.id));
    },
    dispose(): void {
      if (disposed) return;
      for (const id of [...running.keys()]) stop(id);
      for (const s of sources.values()) if (s.manifest.core) options.core?.(s.manifest.core, null);
      disposed = true;
      if (frame !== 0) cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('focus', onFocusChange);
      window.removeEventListener('blur', onFocusChange);
      document.removeEventListener('visibilitychange', onFocusChange);
      document.documentElement.removeAttribute(PAUSED_ATTRIBUTE);
      styles.removeAll();
      userStyle?.remove();
      userStyle = null;
      coreValues.clear();
      layer?.remove();
      layer = null;
      canvas = null;
      graphics = null;
      sources.clear();
      failures.clear();
    },
  };
}
