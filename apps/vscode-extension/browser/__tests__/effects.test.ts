/** @jest-environment jsdom */

import { CaretEvent, EffectHostApi, InsertEvent } from '@woodfish/renderer-runtime';
import { startEffectsPoller, watchMonaco } from '../effects';

interface MockEditor {
  editor: HTMLDivElement;
  guard: HTMLDivElement;
  layer: HTMLDivElement;
  cursor: HTMLDivElement;
  input: HTMLTextAreaElement;
}

function makeRect(left: number, top: number, right: number, bottom: number): DOMRect {
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

function createEditor(options: {
  guardRect: [number, number, number, number];
  layerRect: [number, number, number, number];
  cursorLeft: number;
  cursorTop: number;
}): MockEditor {
  const editor = document.createElement('div');
  editor.className = 'monaco-editor';
  const guard = document.createElement('div');
  guard.className = 'overflow-guard';
  const layer = document.createElement('div');
  layer.className = 'cursors-layer';
  const cursor = document.createElement('div');
  cursor.className = 'cursor';
  cursor.style.left = `${options.cursorLeft}px`;
  cursor.style.top = `${options.cursorTop}px`;
  cursor.style.width = '6px';
  cursor.style.height = '18px';
  const input = document.createElement('textarea');
  layer.append(cursor);
  guard.append(layer, input);
  editor.append(guard);
  document.body.append(editor);

  jest.spyOn(guard, 'getBoundingClientRect').mockReturnValue(makeRect(...options.guardRect));
  jest.spyOn(layer, 'getBoundingClientRect').mockReturnValue(makeRect(...options.layerRect));
  return { editor, guard, layer, cursor, input };
}

function createMockHost(): {
  host: EffectHostApi;
  carets: CaretEvent[];
  inserts: InsertEvent[];
} {
  const carets: CaretEvent[] = [];
  const inserts: InsertEvent[] = [];
  const host: EffectHostApi = {
    apply: jest.fn(),
    preview: jest.fn(() => null),
    insert: jest.fn((event: InsertEvent) => {
      inserts.push(event);
    }),
    caret: jest.fn((event: CaretEvent) => {
      carets.push(event);
    }),
    streamEnd: jest.fn(),
    themeChanged: jest.fn(),
    setUserCss: jest.fn(),
    status: jest.fn(() => []),
    dispose: jest.fn(),
  };
  return { host, carets, inserts };
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: hidden ? 'hidden' : 'visible',
  });
}

describe('watchMonaco', () => {
  let frames: Map<number, FrameRequestCallback>;
  let nextFrameId: number;

  function flushFrames(): void {
    const batch = [...frames.entries()];
    frames.clear();
    for (const [, callback] of batch) {
      callback(performance.now());
    }
  }

  beforeEach(() => {
    frames = new Map();
    nextFrameId = 1;
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        const id = nextFrameId;
        nextFrameId += 1;
        frames.set(id, callback);
        return id;
      });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => {
      frames.delete(id);
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    jest.restoreAllMocks();
  });

  it('attaches editor owner and .overflow-guard clip, and breaks trail + clears typed on same-frame split switch', () => {
    const left = createEditor({
      guardRect: [60, 40, 500, 700],
      layerRect: [100, 50, 500, 700],
      cursorLeft: 20,
      cursorTop: 30,
    });
    const right = createEditor({
      guardRect: [510, 40, 960, 700],
      layerRect: [550, 50, 960, 700],
      cursorLeft: 12,
      cursorTop: 80,
    });
    const { host, carets, inserts } = createMockHost();
    const stop = watchMonaco(host);

    // Focus left split editor and flush its initial caret.
    left.editor.classList.add('focused');
    left.input.focus();
    flushFrames();

    expect(carets).toHaveLength(1);
    expect(carets[0].owner).toBe(left.editor);
    expect(carets[0]).toMatchObject({
      x: 120,
      y: 80,
      width: 6,
      height: 18,
      source: 'user',
      visible: true,
      clip: { left: 60, top: 40, right: 500, bottom: 700 },
    });

    // Type a character in the left editor, then switch focus to the right editor in the same frame
    // (before rAF flushes, well within the 250ms typing window).
    left.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    left.editor.classList.remove('focused');
    right.editor.classList.add('focused');
    right.input.focus();

    // hide() must have been emitted synchronously on focus switch before the next rAF.
    expect(carets).toHaveLength(2);
    expect(carets[1]).toMatchObject({ source: 'user', visible: false });

    flushFrames();

    // No spurious insert particles in the right editor from the left editor's keystroke.
    expect(inserts).toHaveLength(0);
    expect(carets).toHaveLength(3);
    expect(carets[2].owner).toBe(right.editor);
    expect(carets[2]).toMatchObject({
      x: 562,
      y: 130,
      width: 6,
      height: 18,
      source: 'user',
      visible: true,
      clip: { left: 510, top: 40, right: 960, bottom: 700 },
    });

    stop();
  });

  it('still emits insert events when typing and cursor move stay inside the same editor', () => {
    const editor = createEditor({
      guardRect: [40, 20, 600, 500],
      layerRect: [80, 30, 600, 500],
      cursorLeft: 10,
      cursorTop: 10,
    });
    const { host, inserts } = createMockHost();
    const stop = watchMonaco(host);

    editor.editor.classList.add('focused');
    editor.input.focus();
    flushFrames();

    editor.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    editor.cursor.style.left = '18px';
    window.dispatchEvent(new Event('resize'));
    flushFrames();

    expect(inserts).toHaveLength(1);
    expect(inserts[0].block).toBe(editor.editor);
    expect(inserts[0]).toMatchObject({ text: 'x', x: 98, y: 40 });
    stop();
  });
});

describe('startEffectsPoller', () => {
  async function flushMicrotasks(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
  }

  beforeEach(() => {
    jest.useFakeTimers();
    setDocumentHidden(false);
    jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  });

  afterEach(() => {
    setDocumentHidden(false);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('stops polling on blur and resumes with a single poll on focus without concurrent timers', async () => {
    const run = jest.fn(async () => undefined);
    const stop = startEffectsPoller(run, 1500);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(1);

    // Regular interval runs while focused and visible.
    jest.advanceTimersByTime(1500);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(2);

    // Blur cancels the timer: zero idle polls over 10s.
    window.dispatchEvent(new Event('blur'));
    jest.advanceTimersByTime(10000);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);

    // Focus immediately resumes once, and back-to-back focus/visibility events do not multiply timers.
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(3);
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(1500);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(4);
    expect(jest.getTimerCount()).toBe(1);

    stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops polling when hidden and resumes only when both visible and focused', async () => {
    const run = jest.fn(async () => undefined);
    const stop = startEffectsPoller(run, 1500);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(1);

    // Hide document: polling stops completely.
    setDocumentHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    jest.advanceTimersByTime(6000);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    // Focus while still hidden must not resume polling.
    window.dispatchEvent(new Event('focus'));
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    // Becoming visible again resumes polling immediately with a single scheduled timer.
    setDocumentHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(1);

    stop();
  });

  it('performs one initial load when starting unfocused without leaving an idle timer', async () => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    const run = jest.fn(async () => undefined);
    const stop = startEffectsPoller(run, 1500);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    jest.advanceTimersByTime(5000);
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(1);

    stop();
  });

  it('does not overlap in-flight polls or leave stale timers after blur during fetch', async () => {
    let resolveRun: () => void = () => undefined;
    const run = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        })
    );
    const stop = startEffectsPoller(run, 1500);
    expect(run).toHaveBeenCalledTimes(1);

    // Triggering focus/visibility while in-flight must not start a second concurrent run.
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(run).toHaveBeenCalledTimes(1);

    // Blurring before the in-flight run finishes prevents scheduling a timer on completion.
    window.dispatchEvent(new Event('blur'));
    resolveRun();
    await flushMicrotasks();
    expect(jest.getTimerCount()).toBe(0);

    stop();
  });
});
