import { Disposer } from './disposers';
import { CaretEvent, ClipRect, InsertEvent } from './effectHost';

export type { ClipRect } from './effectHost';

export interface TextEventSink {
  insert(event: InsertEvent): void;
  caret(event: CaretEvent): void;
}

export interface Clipper {
  element: Element;
  x: boolean;
  y: boolean;
}

export function clippingAncestors(element: Element): Clipper[] {
  const clippers: Clipper[] = [];
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node === document.body || node === document.documentElement) continue;
    const style = getComputedStyle(node);
    const paint = /paint|strict|content/.test(style.contain);
    const x = paint || style.overflowX !== 'visible';
    const y = paint || style.overflowY !== 'visible';
    if (x || y) clippers.push({ element: node, x, y });
  }
  return clippers;
}

export function cutArea(area: ClipRect, box: ClipRect, x = true, y = true): ClipRect {
  const left = x ? Math.max(area.left, box.left) : area.left;
  const top = y ? Math.max(area.top, box.top) : area.top;
  return {
    left,
    top,
    right: Math.max(left, x ? Math.min(area.right, box.right) : area.right),
    bottom: Math.max(top, y ? Math.min(area.bottom, box.bottom) : area.bottom),
  };
}

export function visibleArea(clippers: readonly Clipper[]): ClipRect {
  let area: ClipRect = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (const { element, x, y } of clippers) {
    area = cutArea(area, element.getBoundingClientRect(), x, y);
  }
  return area;
}

export function canSee(owner: Element, x: number, y: number, area: ClipRect): boolean {
  if (x < area.left || x >= area.right || y < area.top || y >= area.bottom) return false;
  const hit =
    typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
  return hit === null || owner.contains(hit) || hit.contains(owner);
}

const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre, dd, dt';
const INSERTING_INPUT = new Set([
  'insertText',
  'insertReplacementText',
  'insertCompositionText',
  'insertFromPaste',
  'insertFromDrop',
  'insertParagraph',
  'insertLineBreak',
]);

const lineInArea = (x: number, y: number, h: number, a: ClipRect): boolean =>
  a.bottom > a.top && x >= a.left && x < a.right && y < a.bottom && y + h > a.top;

function lastTextNode(root: Node): Text | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      (n as Text).data.trim().length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
  });
  return walker.lastChild() as Text | null;
}

function rectsOf(node: Text, start: number, end: number): DOMRect[] {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return [...range.getClientRects()].filter((r) => r.width > 0 || r.height > 0);
}

function createRateMeter(): (chars: number) => number {
  let rate = 0;
  let last = 0;
  return (chars: number): number => {
    const now = performance.now();
    const sec = Math.max(0.016, (now - last) / 1000);
    rate = last === 0 ? chars / sec : rate * 0.7 + (chars / sec) * 0.3;
    last = now;
    return rate;
  };
}

export interface StreamWatcher {
  reposition(): void;
  dispose(): void;
}

export interface StreamOptions {
  cover?: (area: ClipRect) => ClipRect;
}

export function watchStream(
  root: Element,
  sink: TextEventSink,
  options: StreamOptions = {}
): StreamWatcher {
  const measure = createRateMeter();
  const clippers = clippingAncestors(root);
  let last: { node: Text; offset: number } | null = null;
  let frame = 0;
  let pendingText = false;
  let disposed = false;
  let streaming = false;
  let shown = false;

  const hide = (): void => {
    if (shown) {
      shown = false;
      sink.caret({ x: 0, y: 0, width: 0, height: 0, source: 'ai', visible: false });
    }
  };

  function flush(): void {
    frame = 0;
    if (disposed) return;
    const node = lastTextNode(root);
    if (!node) return hide();
    const start = last && last.node === node ? Math.min(last.offset, node.length) : 0;
    const appended = pendingText && start < node.length;
    pendingText = false;
    const rects = appended
      ? rectsOf(node, start, node.length)
      : rectsOf(node, Math.max(0, node.length - 1), node.length);
    const end = rects[rects.length - 1];
    if (!end) {
      if (root.getClientRects().length === 0) {
        last = { node, offset: node.length };
        hide();
      }
      return;
    }
    last = { node, offset: node.length };
    streaming ||= appended;
    if (!streaming) return;
    const seen = visibleArea(clippers);
    const area = options.cover ? options.cover(seen) : seen;
    const visible = lineInArea(end.right - 1, end.top, end.height, area);
    if (appended) {
      const text = node.data.slice(start);
      const rate = measure(text.length);
      if (visible && canSee(root, end.right - 1, end.top + end.height / 2, area)) {
        const parent = node.parentElement;
        const block = parent?.closest(BLOCKS) ?? parent;
        sink.insert({
          x: end.right,
          y: end.top,
          height: end.height,
          text,
          source: 'ai',
          rate,
          rects,
          block: block && root.contains(block) ? block : root,
          node,
          start,
        });
      }
    }
    if (visible || shown) {
      shown = visible;
      sink.caret({
        x: end.right,
        y: end.top,
        width: 0,
        height: end.height,
        source: 'ai',
        visible,
        owner: root,
        clip: area,
      });
    }
  }

  const schedule = (text: boolean): void => {
    pendingText ||= text;
    if (frame === 0 && !disposed) frame = requestAnimationFrame(flush);
  };

  const observer = new MutationObserver(() => schedule(true));
  observer.observe(root, { subtree: true, childList: true, characterData: true });
  const initial = lastTextNode(root);
  last = initial ? { node: initial, offset: initial.length } : null;

  return {
    reposition: () => schedule(false),
    dispose(): void {
      disposed = true;
      observer.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    },
  };
}

export function selectionCaretRect(
  editor: Element
): { x: number; y: number; height: number } | null {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!editor.contains(range.startContainer)) return null;
  const rect = range.getClientRects()[0];
  if (rect && rect.height > 0) return { x: rect.left, y: rect.top, height: rect.height };
  const node = range.startContainer;
  const line = node instanceof Element ? node : node.parentElement;
  if (!line) return null;
  const lineBox = (line.matches('br') ? line : line.querySelector('br'))?.parentElement ?? line;
  const box = lineBox.getBoundingClientRect();
  const style = getComputedStyle(lineBox);
  const height = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4;
  return {
    x: box.left + Number.parseFloat(style.paddingLeft || '0'),
    y: box.top + Number.parseFloat(style.paddingTop || '0'),
    height,
  };
}

export function watchEditableTyping(selector: string, sink: TextEventSink): Disposer {
  const measure = createRateMeter();
  let frame = 0;
  let typed = '';
  let lastKey = '';
  let clipped: { editor: Element; clippers: Clipper[] } | null = null;
  const resizes = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;

  const hide = (): void => {
    if (lastKey) {
      lastKey = '';
      sink.caret({ x: 0, y: 0, width: 0, height: 0, source: 'user', visible: false });
    }
  };

  function flush(): void {
    frame = 0;
    if (!document.hasFocus() || document.visibilityState === 'hidden') {
      typed = '';
      return hide();
    }
    const editor = document.activeElement?.closest(selector) ?? null;
    const rect = editor ? selectionCaretRect(editor) : null;
    if (!editor || !rect) {
      typed = '';
      return hide();
    }
    if (clipped?.editor !== editor) {
      lastKey = '';
      clipped = { editor, clippers: clippingAncestors(editor) };
      resizes?.disconnect();
      if (clipped.clippers[0]) resizes?.observe(clipped.clippers[0].element);
    }
    const area = visibleArea(clipped.clippers);
    const visible = lineInArea(rect.x, rect.y, rect.height, area);
    if (typed) {
      const text = typed;
      typed = '';
      const rate = measure(text.length);
      const node = document.getSelection()?.anchorNode ?? null;
      if (visible && canSee(editor, rect.x, rect.y + rect.height / 2, area)) {
        sink.insert({
          x: rect.x,
          y: rect.y,
          height: rect.height,
          text,
          source: 'user',
          rate,
          rects: [],
          block: node instanceof Element ? node : (node?.parentElement ?? null),
          node: null,
          start: 0,
        });
      }
    }
    if (!visible) return hide();
    const key = `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.height)},${Math.round(area.left)},${Math.round(area.top)},${Math.round(area.right)},${Math.round(area.bottom)}`;
    if (key !== lastKey) {
      lastKey = key;
      sink.caret({
        x: rect.x,
        y: rect.y,
        width: 0,
        height: rect.height,
        source: 'user',
        visible: true,
        owner: editor,
        clip: area,
      });
    }
  }

  function schedule(): void {
    if (frame === 0) frame = requestAnimationFrame(flush);
  }

  const onInput = (event: Event): void => {
    const input = event as InputEvent;
    if (!(input.target instanceof Element) || !input.target.closest(selector)) return;
    if (INSERTING_INPUT.has(input.inputType) && !input.isComposing) {
      typed += input.data ?? (input.inputType.startsWith('insertFrom') ? ' ' : '\n');
    }
    schedule();
  };
  const onCompositionEnd = (event: Event): void => {
    const comp = event as CompositionEvent;
    if (comp.target instanceof Element && comp.target.closest(selector)) {
      typed += comp.data ?? '';
      schedule();
    }
  };

  const listeners: Array<[EventTarget, string, (event: Event) => void]> = [
    [document, 'input', onInput],
    [document, 'compositionend', onCompositionEnd],
    [document, 'selectionchange', schedule],
    [document, 'focusin', schedule],
    [document, 'focusout', schedule],
    [window, 'focus', schedule],
    [window, 'blur', schedule],
    [document, 'visibilitychange', schedule],
    [document, 'scroll', schedule],
    [window, 'resize', schedule],
  ];
  for (const [t, type, fn] of listeners)
    t.addEventListener(type, fn, { capture: true, passive: true });
  schedule();
  return () => {
    for (const [t, type, fn] of listeners) t.removeEventListener(type, fn, { capture: true });
    resizes?.disconnect();
    if (frame !== 0) cancelAnimationFrame(frame);
  };
}
