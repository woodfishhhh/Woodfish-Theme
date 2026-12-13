import * as React from 'react';
import {
  BackgroundImageError,
  EffectStatus,
  buildBackgroundFillImage,
  resizeBackgroundImage,
} from '@woodfish/renderer-runtime';
import {
  DEFAULT_BACKGROUND,
  EffectParamSpec,
  FONT_PRESETS,
  PERFORMANCE_MODE_SPECS,
  WoodfishPalette,
} from '@woodfish/theme-core';
import { DshBackgroundEntry } from '../protocol';
import {
  DSH_DEFAULT_BACKGROUND_ID,
  DSH_GRADIENT_BACKGROUND_ID,
  DshMode,
  dshPalettes,
} from '../settings';
import { DshBackgroundClient } from './backgrounds';
import {
  ColorControlState,
  blurColorControl,
  createColorControlState,
  focusColorControl,
  inputColorControl,
  keyDownColorControl,
  pickColorControl,
  syncColorControlValue,
} from './colorControlState';
import { DshThemePreference } from './dshClientTypes';
import { WoodfishClientRuntime } from './runtime';

type SectionTab = 'all' | 'theme' | 'background' | 'effects' | 'css';
type Child = React.ReactNode;

const h = React.createElement;
const SEGMENT_LIMIT = 4;
const THUMB_EDGE = 240;
const TABS: ReadonlyArray<readonly [SectionTab, string]> = [
  ['all', '全部'],
  ['theme', '主题'],
  ['background', '背景'],
  ['effects', '效果参数'],
  ['css', '自定义 CSS'],
];
const APPEARANCES: ReadonlyArray<readonly [DshThemePreference, string]> = [
  ['light', '浅色'],
  ['dark', '深色'],
  ['system', '跟随系统'],
];
const DEFAULT_EXPANDED = ['squircle-corners', 'code-gradient', 'rainbow-text', 'glass'];

const div = (className: string, ...children: Child[]): React.ReactElement =>
  h('div', { className }, ...children);
const btn = (
  label: string,
  onClick: () => void,
  extra: Record<string, unknown> = {}
): React.ReactElement =>
  h('button', { type: 'button', className: 'wf-btn', onClick, ...extra }, label);

const sectionHead = (title: string, desc: string, ...actions: Child[]): React.ReactElement =>
  div(
    'wf-section-head',
    h(
      'div',
      null,
      h('h3', { className: 'wf-section-title' }, title),
      h('p', { className: 'wf-section-desc' }, desc)
    ),
    ...actions
  );

function formatParamValue(
  spec: EffectParamSpec,
  value: number | boolean | string | undefined
): string {
  if (typeof value !== 'number') return String(value ?? '');
  const step = spec.step ?? 1;
  const decimals = step >= 1 ? 0 : Math.min(3, String(step).split('.')[1]?.length ?? 2);
  return `${value.toFixed(decimals)}${spec.unit === 'deg' ? '°' : (spec.unit ?? '')}`;
}

function toHexColor(value: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : '#ffffff';
}

function ColorParamControl(props: {
  effectId: string;
  paramKey: string;
  label: string;
  value: string;
  onChange: (next: string, immediate: boolean) => void;
}): React.ReactElement {
  const { effectId, paramKey, label, value, onChange } = props;
  const stateRef = React.useRef<ColorControlState>(createColorControlState(value));
  const [state, setState] = React.useState<ColorControlState>(() => stateRef.current);
  const commit = (next: ColorControlState): void => {
    stateRef.current = next;
    setState(next);
  };
  const apply = (t: {
    state: ColorControlState;
    emit?: { value: string; immediate: boolean } | null;
  }): void => {
    commit(t.state);
    if (t.emit) onChange(t.emit.value, t.emit.immediate);
  };

  React.useEffect(() => {
    const synced = syncColorControlValue(stateRef.current, value);
    if (synced !== stateRef.current) commit(synced);
  }, [value]);

  return div(
    'wf-color-wrap',
    h('input', {
      type: 'color',
      className: 'wf-color-input',
      value: toHexColor(value),
      'aria-label': label,
      'data-woodfish-effect-id': effectId,
      'data-woodfish-effect-param': paramKey,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => apply(pickColorControl(e.target.value)),
    }),
    h('input', {
      type: 'text',
      className: 'wf-color-text',
      value: state.draft,
      'aria-label': `${label} 色值`,
      onFocus: () => commit(focusColorControl(stateRef.current, value)),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
        apply(inputColorControl(stateRef.current, e.target.value, value)),
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        const t = keyDownColorControl(stateRef.current, e.key, value);
        if (!t) return;
        e.preventDefault();
        e.stopPropagation();
        apply(t);
        if (t.blur) e.currentTarget.blur();
      },
      onBlur: () => apply(blurColorControl(stateRef.current, value)),
    })
  );
}

function renderSwitch(
  checked: boolean,
  label: string,
  onToggle: () => void,
  extra: Record<string, unknown> = {}
): React.ReactElement {
  return h(
    'button',
    {
      type: 'button',
      role: 'switch',
      className: 'wf-switch',
      'aria-checked': String(checked),
      'aria-label': label,
      onClick: onToggle,
      ...extra,
    },
    h('span', { className: 'wf-switch-thumb', 'aria-hidden': 'true' })
  );
}

function renderParamControl(
  effectId: string,
  key: string,
  spec: EffectParamSpec,
  value: number | boolean | string | undefined,
  onChange: (next: number | boolean | string, immediate: boolean) => void
): React.ReactElement {
  const data = { 'data-woodfish-effect-id': effectId, 'data-woodfish-effect-param': key };
  if (spec.type === 'boolean') {
    const checked = value === true;
    return renderSwitch(checked, spec.label, () => onChange(!checked, true), data);
  }
  if (spec.type === 'number') {
    const num = typeof value === 'number' ? value : Number(spec.default);
    return div(
      'wf-slider-wrap',
      h('input', {
        type: 'range',
        className: 'wf-range',
        min: spec.min,
        max: spec.max,
        step: spec.step ?? 'any',
        value: num,
        'aria-label': spec.label,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          onChange(Number(e.target.value), false),
        ...data,
      }),
      h(
        'span',
        { className: 'wf-value-badge', 'data-woodfish-effect-output': key },
        formatParamValue(spec, num)
      )
    );
  }
  if (spec.type === 'color') {
    return h(ColorParamControl, {
      effectId,
      paramKey: key,
      label: spec.label,
      value: typeof value === 'string' ? value : String(spec.default),
      onChange,
    });
  }
  const options = spec.options ?? [];
  const current = typeof value === 'string' ? value : String(spec.default);
  if (options.length <= SEGMENT_LIMIT) {
    return h(
      'div',
      { className: 'wf-segments', role: 'radiogroup', 'aria-label': spec.label, ...data },
      ...options.map((opt) =>
        h(
          'button',
          {
            key: opt.value,
            type: 'button',
            role: 'radio',
            className: 'wf-segment',
            'aria-checked': String(opt.value === current),
            'data-value': opt.value,
            onClick: () => onChange(opt.value, true),
          },
          opt.label
        )
      )
    );
  }
  return h(
    'select',
    {
      className: 'wf-select',
      value: current,
      'aria-label': spec.label,
      onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value, true),
      ...data,
    },
    ...options.map((opt) => h('option', { key: opt.value, value: opt.value }, opt.label))
  );
}

function renderParamRows(
  effect: EffectStatus,
  runtime: WoodfishClientRuntime
): React.ReactElement[] {
  return Object.entries(effect.manifest.params).map(([key, spec]) => {
    const opts = spec.type === 'select' ? (spec.options ?? []) : [];
    const stacked =
      spec.type === 'select' &&
      opts.length <= SEGMENT_LIMIT &&
      (opts.length >= 3 || opts.reduce((s, o) => s + o.label.length, 0) > 14);
    return h(
      'div',
      { key, className: stacked ? 'wf-param-row wf-param-stacked' : 'wf-param-row' },
      div(
        'wf-param-label-wrap',
        div(
          'wf-param-label',
          spec.label,
          effect.overrides.includes(key)
            ? h('span', { className: 'wf-param-override' }, 'user.css 覆盖')
            : null
        ),
        spec.description ? div('wf-param-desc', spec.description) : null
      ),
      div(
        'wf-param-control',
        renderParamControl(effect.id, key, spec, effect.values[key], (next, immediate) => {
          runtime.setEffectParam(effect.id, { [key]: next }, immediate);
        })
      )
    );
  });
}

function renderPaletteCard(
  mode: DshMode,
  selectedSlug: string | null,
  palette: WoodfishPalette | null,
  onSelect: (slug: string | null) => void
): React.ReactElement {
  const slug = palette?.slug ?? null;
  const dark = mode === 'dark';
  const bg = palette ? palette.ui.bg : dark ? '#151517' : '#ffffff';
  const sidebar = palette ? palette.ui.bgAlt : dark ? '#1c1d20' : '#f3f4f6';
  const accent = palette ? palette.ui.accent : '#4176e6';
  const kw = palette ? palette.tokens.keyword : dark ? '#93c5fd' : '#2563eb';
  const fn = palette ? palette.tokens.function : dark ? '#c4b5fd' : '#7c3aed';
  const str = palette ? palette.tokens.string : dark ? '#86efac' : '#16a34a';
  const label = palette ? palette.label : dark ? 'dsh 原生深色' : 'dsh 原生浅色';
  return h(
    'button',
    {
      key: slug ?? `default-${mode}`,
      type: 'button',
      role: 'radio',
      className: 'wf-palette-card',
      'aria-checked': String(selectedSlug === slug),
      onClick: () => onSelect(slug),
      [dark ? 'data-woodfish-palette-dark' : 'data-woodfish-palette-light']: slug ?? 'default',
    },
    h(
      'div',
      {
        className: 'wf-palette-preview',
        style: { background: `linear-gradient(90deg, ${sidebar} 0 28%, ${bg} 28% 100%)` },
        'aria-hidden': 'true',
      },
      div(
        'wf-palette-bars',
        h('span', { className: 'wf-palette-dot', style: { background: accent } }),
        h('span', { className: 'wf-palette-bar', style: { background: kw } }),
        h('span', { className: 'wf-palette-bar', style: { background: fn } })
      ),
      div(
        'wf-palette-bars',
        h('span', { className: 'wf-palette-bar', style: { background: str } }),
        h('span', { className: 'wf-palette-bar', style: { background: accent } })
      )
    ),
    h('span', { className: 'wf-palette-name', title: label }, label)
  );
}

export function WoodfishNavIcon(): React.ReactElement {
  return h(
    'svg',
    {
      width: 16,
      height: 16,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    h('path', {
      d: 'M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4.5a4.5 4.5 0 0 0 0-9H12Z',
    }),
    h('circle', { cx: 8.5, cy: 9.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
    h('circle', { cx: 12, cy: 7.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
    h('circle', { cx: 15.5, cy: 9.5, r: 1.1, fill: 'currentColor', stroke: 'none' })
  );
}

export function createWoodfishSettingsSection(
  runtime: WoodfishClientRuntime,
  backgrounds: DshBackgroundClient
): () => React.ReactElement {
  const darkPalettes = dshPalettes('dark');
  const lightPalettes = dshPalettes('light');

  return function WoodfishSettingsSection(): React.ReactElement {
    const snap = React.useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
    const [activeTab, setActiveTab] = React.useState<SectionTab>('all');
    const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(
      () => new Set(DEFAULT_EXPANDED)
    );
    const [entries, setEntries] = React.useState<readonly DshBackgroundEntry[]>([]);
    const [thumbs, setThumbs] = React.useState<Readonly<Record<string, string>>>({});
    const [bgStatus, setBgStatus] = React.useState('');
    const [uploading, setUploading] = React.useState(false);
    const [dragging, setDragging] = React.useState(false);
    const [cssDraft, setCssDraft] = React.useState(() => snap.settings.userCss);
    const fileInputRef = React.useRef<HTMLInputElement | null>(null);
    const thumbUrlsRef = React.useRef<Map<string, string>>(new Map());

    React.useEffect(() => setCssDraft(snap.settings.userCss), [snap.settings.userCss]);

    React.useEffect(() => {
      let alive = true;
      void backgrounds
        .list()
        .then((list) => alive && setEntries(list))
        .catch(() => undefined);
      return (): void => {
        alive = false;
      };
    }, []);

    React.useEffect(() => {
      let alive = true;
      for (const id of [DSH_DEFAULT_BACKGROUND_ID, ...entries.map((e) => e.id)]) {
        if (thumbUrlsRef.current.has(id)) continue;
        void backgrounds
          .load(id)
          .then((blob) => resizeBackgroundImage(blob, THUMB_EDGE, 0.8).catch(() => blob))
          .then((thumb) => {
            if (!alive) return;
            const url = URL.createObjectURL(thumb);
            thumbUrlsRef.current.set(id, url);
            setThumbs((prev) => ({ ...prev, [id]: url }));
          })
          .catch(() => undefined);
      }
      return (): void => {
        alive = false;
      };
    }, [entries]);

    React.useEffect(() => {
      const urls = thumbUrlsRef.current;
      return (): void => {
        for (const url of urls.values()) URL.revokeObjectURL(url);
        urls.clear();
      };
    }, []);

    const handleUpload = React.useCallback(async (file: File) => {
      setUploading(true);
      setBgStatus('正在处理并上传图片……');
      try {
        const saved = await backgrounds.upload(file);
        setEntries(await backgrounds.list().catch(() => [saved]));
        runtime.setBackgroundImage(saved.id);
        setBgStatus(`已上传并应用：${saved.name}`);
      } catch (err) {
        setBgStatus(
          err instanceof BackgroundImageError
            ? err.message
            : `上传失败：${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        setUploading(false);
      }
    }, []);

    const handleRemoveBg = React.useCallback(
      async (id: string) => {
        setUploading(true);
        try {
          await backgrounds.remove(id);
          setEntries((prev) => prev.filter((item) => item.id !== id));
          const oldUrl = thumbUrlsRef.current.get(id);
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl);
            thumbUrlsRef.current.delete(id);
          }
          if (snap.settings.backgroundImage === id)
            runtime.setBackgroundImage(DSH_DEFAULT_BACKGROUND_ID);
          setBgStatus('已删除自定义背景图');
        } catch (err) {
          setBgStatus(`删除失败：${err instanceof Error ? err.message : String(err)}`);
        } finally {
          setUploading(false);
        }
      },
      [snap.settings.backgroundImage]
    );

    const bgEffect = snap.effects.find((e) => e.id === 'background') ?? null;
    const otherEffects = snap.effects.filter((e) => e.id !== 'background');
    const allExpanded = otherEffects.length > 0 && otherEffects.every((e) => expanded.has(e.id));
    const saveText =
      snap.saveState === 'saving'
        ? '正在保存…'
        : snap.saveState === 'saved'
          ? '已保存'
          : snap.saveState === 'error'
            ? (snap.saveError ?? '保存失败')
            : '实时同步';
    const show = (sec: Exclude<SectionTab, 'all'>): boolean =>
      activeTab === 'all' || activeTab === sec;

    const paletteGrid = (mode: DshMode, list: WoodfishPalette[]): React.ReactElement =>
      h(
        'div',
        {
          className: 'wf-palette-grid',
          role: 'radiogroup',
          'aria-label': mode === 'dark' ? '深色外观主题' : '浅色外观主题',
        },
        renderPaletteCard(mode, snap.settings.palette[mode], null, (slug) =>
          runtime.setPalette(mode, slug)
        ),
        ...list.map((p) =>
          renderPaletteCard(mode, snap.settings.palette[mode], p, (slug) =>
            runtime.setPalette(mode, slug)
          )
        )
      );

    const bgTile = (id: string, label: string, bgImage?: string): React.ReactElement =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          className: 'wf-bg-tile',
          'aria-checked': String(snap.settings.backgroundImage === id),
          'data-woodfish-background': id,
          onClick: () => runtime.setBackgroundImage(id),
        },
        h('span', {
          className: 'wf-bg-thumb',
          style: bgImage ? { backgroundImage: bgImage } : undefined,
        }),
        h('span', { className: 'wf-bg-label', title: label }, label)
      );

    return h(
      'div',
      { className: 'wf-root', 'data-woodfish-settings-root': 'true' },
      div(
        'wf-topbar',
        div(
          'wf-title-wrap',
          h('h2', { className: 'wf-title' }, 'Woodfish 主题与视觉效果'),
          h(
            'p',
            { className: 'wf-subtitle' },
            '全量侵入式主题与效果面板：所有修改即时生效并原生持久保存。'
          )
        ),
        div(
          'wf-topbar-actions',
          h(
            'span',
            {
              className: 'wf-status-pill',
              'data-state': snap.saveState,
              'data-woodfish-save-state': snap.saveState,
              role: 'status',
            },
            saveText
          ),
          snap.saveState === 'error'
            ? btn('重试保存', () => runtime.retryPersist(), { 'data-woodfish-retry-save': 'true' })
            : null,
          btn('全部恢复默认', () => runtime.resetAll(), { 'data-woodfish-reset-all': 'true' })
        )
      ),
      h(
        'div',
        { className: 'wf-tabs', role: 'tablist', 'aria-label': 'Woodfish 设置分区' },
        ...TABS.map(([id, label]) =>
          h(
            'button',
            {
              key: id,
              type: 'button',
              role: 'tab',
              className: 'wf-tab',
              'aria-selected': String(activeTab === id),
              'data-woodfish-tab': id,
              onClick: () => setActiveTab(id),
            },
            label
          )
        )
      ),
      show('theme')
        ? h(
            'section',
            { className: 'wf-section', 'data-woodfish-section': 'theme' },
            sectionHead(
              '主题配色',
              '为深色与浅色外观分别选择 Woodfish 主题（涵盖全部 17 套配色、代码高亮、Diff 与侧栏终端）。',
              h(
                'div',
                { className: 'wf-segments', role: 'radiogroup', 'aria-label': 'dsh 外观模式' },
                ...APPEARANCES.map(([id, label]) =>
                  h(
                    'button',
                    {
                      key: id,
                      type: 'button',
                      role: 'radio',
                      className: 'wf-segment',
                      'aria-checked': String(snap.appearance === id),
                      'data-woodfish-appearance': id,
                      onClick: () => runtime.setAppearance(id),
                    },
                    label
                  )
                )
              )
            ),
            div('wf-group-label', `深色外观主题（${darkPalettes.length} 套）`),
            paletteGrid('dark', darkPalettes),
            div('wf-group-label', `浅色外观主题（${lightPalettes.length} 套）`),
            paletteGrid('light', lightPalettes),
            div(
              'wf-param-row wf-param-stacked',
              div(
                'wf-param-label-wrap',
                div('wf-param-label', '字体方案'),
                div(
                  'wf-param-desc',
                  '默认跟随主题（选用 Gemini 主题自动启用现代无衬线与等宽代码字体栈，纯本地渐进回退）'
                )
              ),
              div(
                'wf-param-control',
                h(
                  'div',
                  {
                    className: 'wf-segments',
                    role: 'radiogroup',
                    'aria-label': '字体方案',
                    'data-woodfish-font-preset': 'true',
                  },
                  ...FONT_PRESETS.map((preset) =>
                    h(
                      'button',
                      {
                        key: preset.id,
                        type: 'button',
                        role: 'radio',
                        className: 'wf-segment',
                        title: preset.description,
                        'aria-checked': String(snap.settings.fontPreset === preset.id),
                        'data-value': preset.id,
                        onClick: () => runtime.setFontPreset(preset.id),
                      },
                      preset.label
                    )
                  )
                )
              )
            ),
            div(
              'wf-param-row wf-param-stacked',
              div(
                'wf-param-label-wrap',
                div('wf-param-label', '滚动与性能预设'),
                div(
                  'wf-param-desc',
                  '流畅模式保留配色、字体与苹果圆角，关闭全屏透明叠加、正文彩虹重绘与流光动画，显著降低滚动开销'
                )
              ),
              div(
                'wf-param-control',
                h(
                  'div',
                  {
                    className: 'wf-segments',
                    role: 'radiogroup',
                    'aria-label': '滚动与性能预设',
                    'data-woodfish-perf-mode': 'true',
                  },
                  ...PERFORMANCE_MODE_SPECS.map((spec) =>
                    h(
                      'button',
                      {
                        key: spec.id,
                        type: 'button',
                        role: 'radio',
                        className: 'wf-segment',
                        title: spec.description,
                        'aria-checked': String(snap.settings.performanceMode === spec.id),
                        'data-value': spec.id,
                        onClick: () => runtime.setPerformanceMode(spec.id),
                      },
                      spec.label
                    )
                  )
                )
              )
            )
          )
        : null,
      show('background')
        ? h(
            'section',
            {
              className: 'wf-section wf-bg-dropzone',
              'data-woodfish-section': 'background',
              'data-dragging': String(dragging),
              onDragOver: (e: React.DragEvent) => {
                e.preventDefault();
                setDragging(true);
              },
              onDragLeave: () => setDragging(false),
              onDrop: (e: React.DragEvent) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer?.files?.[0];
                if (file) void handleUpload(file);
              },
            },
            sectionHead(
              '窗口背景与毛玻璃',
              '选择预设《彩云》、彩云渐变或上传本地图片（支持拖放，持久保存在本机 dsh 目录）；下方滑块实时调节全部背景参数。',
              div(
                'wf-effect-actions',
                bgEffect
                  ? btn('恢复背景默认', () => runtime.resetEffect('background'), {
                      'data-woodfish-effect-reset': 'background',
                    })
                  : null,
                bgEffect
                  ? renderSwitch(
                      bgEffect.values.enabled,
                      '窗口背景',
                      () =>
                        runtime.setEffectParam(
                          'background',
                          { enabled: !bgEffect.values.enabled },
                          true
                        ),
                      { 'data-woodfish-effect-switch': 'background' }
                    )
                  : null
              )
            ),
            h(
              'div',
              { className: 'wf-bg-grid', role: 'radiogroup', 'aria-label': '背景图片' },
              bgTile(
                DSH_DEFAULT_BACKGROUND_ID,
                '彩云（预设）',
                thumbs[DSH_DEFAULT_BACKGROUND_ID]
                  ? `url("${thumbs[DSH_DEFAULT_BACKGROUND_ID]}")`
                  : undefined
              ),
              bgTile(
                DSH_GRADIENT_BACKGROUND_ID,
                '彩云渐变',
                buildBackgroundFillImage(DEFAULT_BACKGROUND.fill)
              ),
              ...entries.map((entry) =>
                h(
                  'div',
                  { key: entry.id, className: 'wf-bg-tile-wrap' },
                  bgTile(
                    entry.id,
                    entry.name,
                    thumbs[entry.id] ? `url("${thumbs[entry.id]}")` : undefined
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'wf-bg-remove',
                      'aria-label': `删除 ${entry.name}`,
                      'data-woodfish-background-remove': entry.id,
                      disabled: uploading,
                      onClick: () => void handleRemoveBg(entry.id),
                    },
                    '×'
                  )
                )
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'wf-bg-tile',
                  disabled: uploading,
                  'data-woodfish-background-upload': 'true',
                  onClick: () => fileInputRef.current?.click(),
                },
                h('span', { className: 'wf-bg-thumb' }, '+'),
                h('span', { className: 'wf-bg-label' }, uploading ? '上传中…' : '上传图片…')
              )
            ),
            h('input', {
              ref: fileInputRef,
              type: 'file',
              accept: 'image/jpeg,image/png,image/webp',
              hidden: true,
              'data-woodfish-background-file': 'true',
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleUpload(file);
              },
            }),
            bgStatus
              ? h(
                  'div',
                  { className: 'wf-hint', role: 'status', 'data-woodfish-bg-status': 'true' },
                  bgStatus
                )
              : null,
            bgEffect ? div('wf-effect-body', ...renderParamRows(bgEffect, runtime)) : null
          )
        : null,
      show('effects')
        ? h(
            'section',
            { className: 'wf-section', 'data-woodfish-section': 'effects' },
            sectionHead(
              `视觉与动效参数（${otherEffects.length} 项）`,
              '每项效果均按其 effect.json 参数定义完整生成独立开关与全部可调控件，拖动即实时生效。',
              div(
                'wf-effect-actions',
                btn(
                  allExpanded ? '全部收起' : '展开全部参数',
                  () =>
                    setExpanded(allExpanded ? new Set() : new Set(otherEffects.map((e) => e.id))),
                  { 'data-woodfish-expand-all': 'true' }
                ),
                btn('重置全部效果', () => runtime.resetAllEffects(), {
                  'data-woodfish-effects-reset-all': 'true',
                })
              )
            ),
            div(
              'wf-effect-list',
              ...otherEffects.map((effect) => {
                const count = Object.keys(effect.manifest.params).length;
                const open = expanded.has(effect.id);
                return h(
                  'div',
                  {
                    key: effect.id,
                    className: 'wf-effect-card',
                    'data-woodfish-effect': effect.id,
                    'data-state': effect.state,
                  },
                  div(
                    'wf-effect-head',
                    div(
                      'wf-effect-info',
                      div(
                        'wf-effect-title-row',
                        h('span', { className: 'wf-effect-name' }, effect.manifest.name),
                        h('span', { className: 'wf-effect-id' }, effect.id)
                      ),
                      effect.manifest.description
                        ? div('wf-effect-desc', effect.manifest.description)
                        : null,
                      effect.error ? div('wf-effect-error', `加载失败：${effect.error}`) : null
                    ),
                    div(
                      'wf-effect-actions',
                      count > 0
                        ? btn(
                            open ? `收起参数（${count}）` : `参数（${count}）`,
                            () =>
                              setExpanded((prev) => {
                                const next = new Set(prev);
                                if (next.has(effect.id)) next.delete(effect.id);
                                else next.add(effect.id);
                                return next;
                              }),
                            {
                              'aria-expanded': String(open),
                              'data-woodfish-effect-toggle': effect.id,
                            }
                          )
                        : null,
                      renderSwitch(
                        effect.values.enabled,
                        effect.manifest.name,
                        () =>
                          runtime.setEffectParam(
                            effect.id,
                            { enabled: !effect.values.enabled },
                            true
                          ),
                        { 'data-woodfish-effect-switch': effect.id }
                      )
                    )
                  ),
                  open && count > 0
                    ? h(
                        'div',
                        { className: 'wf-effect-body', 'data-woodfish-effect-body': effect.id },
                        ...renderParamRows(effect, runtime),
                        div(
                          'wf-effect-footer',
                          h(
                            'span',
                            { className: 'wf-param-desc' },
                            `CSS 变量前缀：--woodfish-${effect.id}-*`
                          ),
                          btn('恢复此效果默认', () => runtime.resetEffect(effect.id), {
                            'data-woodfish-effect-reset': effect.id,
                          })
                        )
                      )
                    : null
                );
              })
            )
          )
        : null,
      show('css')
        ? h(
            'section',
            { className: 'wf-section', 'data-woodfish-section': 'css' },
            sectionHead(
              '自定义 CSS（user.css）',
              '挂载在页面最末、优先级最高，可直接覆盖任何 --woodfish-<效果>-<参数> 变量或 dsh 界面样式。'
            ),
            h('textarea', {
              className: 'wf-css-editor',
              value: cssDraft,
              spellCheck: false,
              placeholder:
                ':root {\n  --woodfish-caret-trail-color: #ff4d4f;\n  --woodfish-squircle-corners-scale: 1.9;\n}',
              'aria-label': '自定义 CSS',
              'data-woodfish-user-css-input': 'true',
              onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                setCssDraft(e.target.value);
                runtime.setUserCss(e.target.value, false);
              },
            }),
            div(
              'wf-css-actions',
              h('span', { className: 'wf-param-desc' }, '输入后自动实时生效并持久保存。'),
              div(
                'wf-effect-actions',
                btn(
                  '清空 CSS',
                  () => {
                    setCssDraft('');
                    runtime.setUserCss('', true);
                  },
                  { 'data-woodfish-user-css-clear': 'true' }
                ),
                btn('立即保存', () => runtime.setUserCss(cssDraft, true), {
                  className: 'wf-btn wf-btn-primary',
                  'data-woodfish-user-css-apply': 'true',
                })
              )
            )
          )
        : null
    );
  };
}
