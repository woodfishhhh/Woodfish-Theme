import { EffectValues, normalizeEffectManifest } from '@woodfish/theme-core';
import { findCodexPalette } from '../settings';
import { CODEX_CONTROLLER_KEY } from '../protocol';
import { CodexOverlayController, startCodexOverlay } from '../renderer';
import { DIFF_STYLE_ATTRIBUTE, mapDiffColor } from '../renderer/diffs';

type Host = Record<string, unknown>;
const host = globalThis as unknown as Host;

/** The code-gradient core effect (its engine also paints diffs). */
function codeGradient(enabled: boolean): unknown[] {
  return [
    {
      id: 'code-gradient',
      hash: 'code',
      manifest: normalizeEffectManifest({
        name: '代码渐变',
        hosts: ['codex'],
        core: 'code-gradient',
      }),
      values: { enabled } as EffectValues,
    },
  ];
}

/** A trimmed copy of Codex's diff viewer: Shiki spans inside an open shadow root. */
function mountDiff(): ShadowRoot {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.body.innerHTML = '<main data-app-shell-main-surface></main>';
  const viewer = document.createElement('diffs-container');
  const root = viewer.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <pre data-diff><code data-code><div data-content>
      <div data-line="1" data-line-type="change-addition">
        <span style="color:#F67576">const</span>
        <span style="color:#85DF7B">"x"</span>
        <span class="word" style="color:#FA994C"><span style="color:#FA994C">wrapped</span></span>
      </div>
    </div></code></pre>`;
  document.querySelector('main')?.append(viewer);
  return root;
}

function settle(): void {
  for (let index = 0; index < 6; index += 1) {
    jest.runOnlyPendingTimers();
  }
}

function span(root: ShadowRoot, text: string): HTMLElement {
  return [...root.querySelectorAll<HTMLElement>('span')].find(
    (element) => element.firstElementChild === null && element.textContent === text
  ) as HTMLElement;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((callback: FrameRequestCallback) =>
      Number(setTimeout(() => callback(0), 0))
    );
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => clearTimeout(id));
});

afterEach(() => {
  (host[CODEX_CONTROLLER_KEY] as CodexOverlayController | undefined)?.dispose?.();
  delete host[CODEX_CONTROLLER_KEY];
  jest.useRealTimers();
  jest.restoreAllMocks();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('mapDiffColor', () => {
  it("maps the diff viewer's theme colors to palette roles and keeps unknown ones", () => {
    const dracula = findCodexPalette('dracula');
    expect(mapDiffColor('rgb(246, 117, 118)', dracula)).toBe(dracula.tokens.keyword);
    expect(mapDiffColor('rgb(133, 223, 123)', dracula)).toBe(dracula.tokens.string);
    expect(mapDiffColor('rgb(252, 252, 252)', dracula)).toBe(dracula.ui.fg);
    expect(mapDiffColor('rgb(1, 2, 3)', dracula)).toBe('rgb(1, 2, 3)');
    expect(mapDiffColor('rgb(246, 117, 118)', null)).toBe('rgb(246, 117, 118)');
  });
});

describe('diff viewer', () => {
  it('mounts the token styles inside the shadow root and recolors into the palette', () => {
    const root = mountDiff();
    startCodexOverlay({ palette: { dark: 'neon' } }, 'cdp', codeGradient(true));
    settle();
    expect(root.querySelectorAll(`style[${DIFF_STYLE_ATTRIBUTE}]`)).toHaveLength(1);
    const keyword = span(root, 'const');
    expect(keyword.dataset.woodfishOverlayToken).toBe('true');
    // Neon's keyword color (#FF2E97) instead of the viewer's own red.
    expect(keyword.style.getPropertyValue('--woodfish-overlay-gradient-base')).toBe(
      'rgba(255, 46, 151, 1)'
    );
    expect(root.querySelector<HTMLElement>('.word')?.dataset.woodfishOverlayToken).toBeUndefined();
    expect(span(root, 'wrapped').dataset.woodfishOverlayToken).toBe('true');
  });

  it("keeps the viewer's own colors when the mode has no palette", () => {
    const root = mountDiff();
    startCodexOverlay({ palette: { light: 'light' } }, 'cdp', codeGradient(true));
    settle();
    expect(span(root, 'const').style.getPropertyValue('--woodfish-overlay-gradient-base')).toBe(
      'rgba(246, 117, 118, 1)'
    );
  });

  it('finds viewers added later and cleans up when effects are turned off', async () => {
    const overlay = startCodexOverlay({}, 'cdp', codeGradient(true));
    const root = mountDiff();
    // The decorator learns about the new viewer from a mutation record (a microtask).
    await Promise.resolve();
    settle();
    expect(root.querySelectorAll(`style[${DIFF_STYLE_ATTRIBUTE}]`)).toHaveLength(1);
    expect(span(root, 'const').dataset.woodfishOverlayToken).toBe('true');

    overlay.update({}, codeGradient(false));
    settle();
    expect(root.querySelectorAll(`style[${DIFF_STYLE_ATTRIBUTE}]`)).toHaveLength(0);
    expect(root.querySelectorAll('[data-woodfish-overlay-token]')).toHaveLength(0);
  });

  it('leaves the shadow root as it was after dispose', () => {
    const root = mountDiff();
    const before = root.innerHTML;
    const overlay = startCodexOverlay({ palette: { dark: 'dracula' } }, 'cdp', codeGradient(true));
    settle();
    overlay.dispose();
    for (const element of root.querySelectorAll<HTMLElement>('[style]')) {
      element.setAttribute('style', element.style.cssText);
    }
    const normalized = (html: string): string => {
      const scratch = document.createElement('div');
      scratch.innerHTML = html;
      for (const element of scratch.querySelectorAll<HTMLElement>('[style]')) {
        element.setAttribute('style', element.style.cssText);
      }
      return scratch.innerHTML;
    };
    expect(root.innerHTML).toBe(normalized(before));
  });

  it('ignores high-frequency chat mutations without running full-page diff scans', async () => {
    document.body.innerHTML = `
      <main data-app-shell-main-surface>
        <div data-app-action-timeline-scroll>
          <div id="asst" data-markdown-text-style="assistant-message"><p>Start</p></div>
        </div>
      </main>`;
    startCodexOverlay({}, 'cdp', codeGradient(true));
    settle();

    const queryAllSpy = jest.spyOn(document, 'querySelectorAll');
    const asst = document.getElementById('asst')!;
    const p = document.createElement('p');
    p.textContent = 'streaming chunk';
    asst.append(p);
    const nonDiffRow = document.createElement('div');
    nonDiffRow.innerHTML = '<div data-user-message-bubble>hello</div>';
    document.querySelector('[data-app-action-timeline-scroll]')?.append(nonDiffRow);

    await Promise.resolve();
    jest.advanceTimersByTime(500);
    const diffScans = queryAllSpy.mock.calls.filter(([selector]) => selector === 'diffs-container');
    expect(diffScans).toHaveLength(0);
  });

  it('decorates a diffs-container whose shadowRoot is attached more than 150ms after mount', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.innerHTML = '<main data-app-shell-main-surface></main>';
    startCodexOverlay({ palette: { dark: 'neon' } }, 'cdp', codeGradient(true));
    settle();

    // Mount <diffs-container> with shadowRoot === null (simulating lazy custom element upgrade).
    const viewer = document.createElement('diffs-container');
    document.querySelector('main')?.append(viewer);

    // MutationObserver fires -> initial scan at +150ms sees shadowRoot === null and tracks it.
    await Promise.resolve();
    jest.advanceTimersByTime(200);
    expect(viewer.shadowRoot).toBeNull();

    // Attach shadowRoot well after the initial 150ms scan window.
    jest.advanceTimersByTime(200);
    const root = viewer.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <pre data-diff><code data-code><div data-content>
        <div data-line="1" data-line-type="change-addition">
          <span style="color:#F67576">const</span>
        </div>
      </div></code></pre>`;

    // Bounded backoff retry discovers the newly attached shadowRoot and paints it.
    jest.advanceTimersByTime(600);
    settle();

    expect(root.querySelectorAll(`style[${DIFF_STYLE_ATTRIBUTE}]`)).toHaveLength(1);
    const keyword = span(root, 'const');
    expect(keyword.dataset.woodfishOverlayToken).toBe('true');
    expect(keyword.style.getPropertyValue('--woodfish-overlay-gradient-base')).toBe(
      'rgba(255, 46, 151, 1)'
    );
  });

  it('stops retrying when a pending diffs-container never attaches a shadowRoot and cleans up on dispose', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.innerHTML = '<main data-app-shell-main-surface></main>';
    const overlay = startCodexOverlay({}, 'cdp', codeGradient(true));
    settle();

    const viewer = document.createElement('diffs-container');
    document.querySelector('main')?.append(viewer);
    await Promise.resolve();

    // Exhaust the bounded exponential backoff ceiling (150+300+600+1200+2400+4800 ms).
    jest.advanceTimersByTime(15000);
    const queryAllSpy = jest.spyOn(document, 'querySelectorAll');
    jest.advanceTimersByTime(10000);
    expect(queryAllSpy.mock.calls.filter(([s]) => s === 'diffs-container')).toHaveLength(0);

    // A second pending host followed immediately by dispose() leaves no active retry timers.
    const viewer2 = document.createElement('diffs-container');
    document.querySelector('main')?.append(viewer2);
    await Promise.resolve();
    jest.advanceTimersByTime(150);
    overlay.dispose();
    const lateRoot = viewer2.attachShadow({ mode: 'open' });
    lateRoot.innerHTML =
      '<pre data-diff><div data-line="1"><span style="color:#F67576">let</span></div></pre>';
    jest.advanceTimersByTime(5000);
    expect(lateRoot.querySelectorAll(`style[${DIFF_STYLE_ATTRIBUTE}]`)).toHaveLength(0);
  });
});
