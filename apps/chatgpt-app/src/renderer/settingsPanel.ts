import {
  FONT_PRESETS,
  FontPresetId,
  PERFORMANCE_MODE_SPECS,
  PerformanceMode,
} from '@woodfish/theme-core';
import { DOT_ROOT_SELECTOR, selectorOf } from '../selectors';
import {
  CODEX_PALETTE_SLUGS,
  CodexPaletteSlug,
  CodexSettings,
  CodexSettingsPatch,
  codexPaletteMode,
  findCodexPalette,
} from '../settings';
import {
  BackgroundPanelOptions,
  BackgroundSection,
  buildBackgroundSection,
} from './backgroundPanel';
import { EffectsCard, EffectsPanelOptions, buildEffectsCard } from './effectsPanel';
import { Look, element, labelBlock, readLook } from './panelDom';

export const SETTINGS_PANEL_ATTRIBUTE = 'data-woodfish-codex-settings';

const APPEARANCE_ANCHOR = 'input[type="radio"][name="appearance-theme"]';
const IGNORED_SETTINGS_CONTAINERS = [
  selectorOf('timeline'),
  selectorOf('composer'),
  selectorOf('sidebar'),
  DOT_ROOT_SELECTOR,
  '[data-woodfish-effects-layer]',
  `[${SETTINGS_PANEL_ATTRIBUTE}]`,
].join(', ');
const MOUNT_DELAY_MS = 120;
const CODEX_DEFAULT_TILE: Readonly<Record<'dark' | 'light', readonly string[]>> = {
  dark: ['#181818', '#f8a6c8', '#63a8f8', '#83d197', '#339cff'],
  light: ['#ffffff', '#ab4f7a', '#1f4e94', '#3a843f', '#339cff'],
};

export interface SettingsPanelOptions {
  settings: () => CodexSettings;
  change: (patch: CodexSettingsPatch) => void;
  effects: Omit<EffectsPanelOptions, 'location'> & { location: string };
  background: Pick<BackgroundPanelOptions, 'store'>;
  footnote: string;
  nodeAttributes?: Readonly<Record<string, string>>;
}

export interface SettingsPanel {
  refresh: () => void;
  say: (text: string) => void;
  dispose: () => void;
}

function tile(slug: CodexPaletteSlug | null, mode: 'dark' | 'light'): HTMLButtonElement {
  const p = slug ? findCodexPalette(slug) : null;
  const [bg, ...lines] = p
    ? [p.ui.bg, p.tokens.keyword, p.tokens.function, p.tokens.string, p.ui.accent]
    : CODEX_DEFAULT_TILE[mode];
  const widths = ['34%', '58%', '44%', '26%'];
  return element(
    'button',
    'woodfish-settings-tile',
    {
      type: 'button',
      role: 'radio',
      'aria-checked': 'false',
      'aria-label': p ? p.label : 'Codex 默认配色',
      'data-woodfish-palette': slug ?? '',
    },
    [
      element(
        'span',
        'woodfish-settings-preview',
        { 'aria-hidden': 'true', style: `--woodfish-tile-bg: ${bg}` },
        lines.map((c, i) =>
          element('span', '', {
            style: `width: ${widths[i]}; background-color: ${c};${i >= 2 ? ' margin-left: 10%;' : ''}`,
          })
        )
      ),
      element('span', '', {}, [p ? p.label.replace(/^Woodfish /, '') : 'Codex 默认']),
    ]
  );
}

function galleryRow(look: Look, mode: 'dark' | 'light'): HTMLElement {
  const label = mode === 'dark' ? '深色主题' : '浅色主题';
  const desc = mode === 'dark' ? 'Codex 使用深色外观时的配色' : 'Codex 使用浅色外观时的配色';
  const tiles = element('div', 'woodfish-settings-tiles', {
    role: 'radiogroup',
    'aria-label': label,
    'data-woodfish-mode': mode,
  });
  tiles.append(
    tile(null, mode),
    ...CODEX_PALETTE_SLUGS.filter((s) => codexPaletteMode(s) === mode).map((s) => tile(s, mode))
  );
  return element('div', `${look.row} woodfish-settings-gallery-row`, {}, [
    labelBlock(look, label, desc),
    tiles,
  ]);
}

function segmentedRow(
  look: Look,
  label: string,
  desc: string,
  attr: string,
  items: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly description: string;
  }>
): HTMLElement {
  const segments = element(
    'div',
    'woodfish-effect-segments',
    { role: 'radiogroup', 'aria-label': label, [attr]: 'true' },
    items.map((item) =>
      element(
        'button',
        'woodfish-effect-segment',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': 'false',
          title: item.description,
          'data-value': item.id,
        },
        [item.label]
      )
    )
  );
  return element('div', look.row, {}, [
    labelBlock(look, label, desc),
    element('div', look.rowRight, {}, [segments]),
  ]);
}

export function startSettingsPanel(options: SettingsPanelOptions): SettingsPanel {
  let root: HTMLElement | null = null;
  let effects: EffectsCard | null = null;
  let background: BackgroundSection | null = null;
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let disposed = false;

  const sync = (): void => {
    if (!root) return;
    const settings = options.settings();
    for (const group of root.querySelectorAll<HTMLElement>('[data-woodfish-mode]')) {
      const mode = group.dataset.woodfishMode === 'light' ? 'light' : 'dark';
      for (const btn of group.querySelectorAll<HTMLElement>('[data-woodfish-palette]')) {
        btn.setAttribute(
          'aria-checked',
          String(settings.palette[mode] === (btn.dataset.woodfishPalette || null))
        );
      }
    }
    for (const btn of root.querySelectorAll<HTMLElement>(
      '[data-woodfish-font-preset] [data-value]'
    )) {
      btn.setAttribute('aria-checked', String(settings.fontPreset === btn.dataset.value));
    }
    for (const btn of root.querySelectorAll<HTMLElement>(
      '[data-woodfish-perf-mode] [data-value]'
    )) {
      btn.setAttribute('aria-checked', String(settings.performanceMode === btn.dataset.value));
    }
    effects?.sync();
    background?.sync();
  };

  const unmount = (): void => {
    background?.dispose();
    background = effects = null;
    root?.remove();
    root = null;
  };

  const build = (anchor: Element): HTMLElement => {
    const look = readLook(anchor);
    const cardAttrs: Record<string, string> = look.cardStyle ? { style: look.cardStyle } : {};
    const themes = element('div', look.card, cardAttrs, [
      galleryRow(look, 'dark'),
      galleryRow(look, 'light'),
      segmentedRow(
        look,
        '字体方案',
        '默认跟随主题（选用 Gemini 主题自动切换现代无衬线与等宽代码字体栈，纯本地渐进回退）',
        'data-woodfish-font-preset',
        FONT_PRESETS
      ),
      segmentedRow(
        look,
        '滚动与性能预设',
        '流畅模式专为 Windows 10 与核显优化：保留主题配色、字体与苹果圆角，关闭高开销重绘与光晕动画',
        'data-woodfish-perf-mode',
        PERFORMANCE_MODE_SPECS
      ),
    ]);
    themes.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const btn = target?.closest<HTMLElement>('[data-woodfish-palette]');
      const group = btn?.closest<HTMLElement>('[data-woodfish-mode]');
      if (btn && group) {
        const mode = group.dataset.woodfishMode === 'light' ? 'light' : 'dark';
        options.change({ palette: { [mode]: btn.dataset.woodfishPalette || null } });
        sync();
        return;
      }
      const seg = target?.closest<HTMLElement>('[data-value]');
      if (!seg) return;
      if (seg.closest('[data-woodfish-font-preset]')) {
        options.change({ fontPreset: seg.dataset.value as FontPresetId });
        sync();
        return;
      }
      if (seg.closest('[data-woodfish-perf-mode]')) {
        options.change({ performanceMode: seg.dataset.value as PerformanceMode });
        sync();
      }
    });
    effects = buildEffectsCard(look, options.effects);
    background = buildBackgroundSection(look, {
      store: options.background.store,
      image: () => options.settings().backgroundImage,
      choose: (image) => options.change({ backgroundImage: image }),
      workshopEnabled: () => options.settings().workshopEnabled,
      setWorkshopEnabled: (enabled) => options.change({ workshopEnabled: enabled }),
      pauseVideoWhenUnfocused: () => options.settings().pauseVideoWhenUnfocused,
      setPauseVideoWhenUnfocused: (pause) => options.change({ pauseVideoWhenUnfocused: pause }),
    });
    return element(
      'section',
      look.section,
      {
        [SETTINGS_PANEL_ATTRIBUTE]: 'true',
        'aria-label': 'Woodfish 外观',
        ...options.nodeAttributes,
      },
      [
        element('div', look.header, {}, [element('div', look.title, {}, ['Woodfish 外观'])]),
        element('div', look.body, {}, [
          themes,
          effects.card,
          element('div', `${look.card} woodfish-background-card`, cardAttrs, background.rows),
          element('div', 'woodfish-settings-footnote', {}, [options.footnote]),
        ]),
      ]
    );
  };

  const check = (): void => {
    timer = null;
    if (disposed) return;
    const anchor = document.querySelector(APPEARANCE_ANCHOR)?.closest('section') ?? null;
    if (!anchor) return unmount();
    if (root?.isConnected && root.previousElementSibling === anchor) return;
    unmount();
    root = build(anchor);
    anchor.after(root);
    sync();
  };

  const hasRelevantMutation = (records: readonly MutationRecord[]): boolean => {
    if (root) {
      return !root.isConnected || !root.previousElementSibling?.querySelector(APPEARANCE_ANCHOR);
    }
    for (const r of records) {
      if (!r.addedNodes.length) continue;
      if (r.target instanceof Element && r.target.closest(IGNORED_SETTINGS_CONTAINERS)) continue;
      for (const n of r.addedNodes) {
        if (
          n instanceof Element &&
          (n.matches(APPEARANCE_ANCHOR) ||
            (n.firstElementChild !== null && n.querySelector(APPEARANCE_ANCHOR) !== null))
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const observer = new MutationObserver((records) => {
    if (hasRelevantMutation(records) && timer === null && !disposed) {
      timer = globalThis.setTimeout(check, MOUNT_DELAY_MS);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  check();

  return {
    refresh: sync,
    say: (text: string): void => effects?.say(text),
    dispose: (): void => {
      disposed = true;
      observer.disconnect();
      if (timer !== null) globalThis.clearTimeout(timer);
      unmount();
    },
  };
}
