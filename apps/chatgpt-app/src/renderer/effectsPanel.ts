import { EffectStatus } from '@woodfish/renderer-runtime';
import { EffectParamSpec } from '@woodfish/theme-core';
import { Look, element, labelBlock } from './panelDom';

export interface EffectsPanelOptions {
  effects: () => EffectStatus[];
  change: (id: string, values: Record<string, unknown>) => void;
  reset: (id: string | null) => void;
  reload: (() => void) | null;
  location: string;
  userCss: { open: () => boolean; reset: () => boolean } | null;
}

export interface EffectsCard {
  card: HTMLElement;
  sync: () => void;
  say: (text: string) => void;
}

const SEGMENT_LIMIT = 4;

function format(spec: EffectParamSpec, value: unknown): string {
  if (typeof value !== 'number') return String(value);
  const step = spec.step ?? 1;
  const decimals = step >= 1 ? 0 : Math.min(3, String(step).split('.')[1]?.length ?? 2);
  return `${value.toFixed(decimals)}${spec.unit === 'deg' ? '°' : (spec.unit ?? '')}`;
}

function toHex(value: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const s = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  return s ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : '#ffffff';
}

const switchControl = (label: string, attrs: Record<string, string>): HTMLButtonElement =>
  element(
    'button',
    'woodfish-settings-switch',
    { type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-label': label, ...attrs },
    [
      element('span', 'woodfish-settings-switch-track', { 'aria-hidden': 'true' }, [
        element('span', 'woodfish-settings-switch-thumb'),
      ]),
    ]
  );

function paramControl(id: string, key: string, spec: EffectParamSpec): HTMLElement {
  const data = { 'data-woodfish-effect-param': key, 'data-woodfish-effect-id': id };
  if (spec.type === 'boolean') return switchControl(spec.label, data);
  if (spec.type === 'number') {
    return element('div', 'woodfish-effect-slider', {}, [
      element('input', 'woodfish-background-range', {
        type: 'range',
        min: String(spec.min),
        max: String(spec.max),
        step: String(spec.step ?? 'any'),
        'aria-label': spec.label,
        ...data,
      }),
      element('span', 'woodfish-background-value', { 'data-woodfish-effect-output': key }),
    ]);
  }
  if (spec.type === 'color') {
    return element('div', 'woodfish-effect-color', {}, [
      element('input', '', { type: 'color', 'aria-label': spec.label, ...data }),
      element('span', 'woodfish-background-value', { 'data-woodfish-effect-output': key }),
    ]);
  }
  const options = spec.options ?? [];
  if (options.length <= SEGMENT_LIMIT) {
    return element(
      'div',
      'woodfish-effect-segments',
      { role: 'radiogroup', 'aria-label': spec.label, ...data },
      options.map((o) =>
        element(
          'button',
          'woodfish-effect-segment',
          { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-value': o.value },
          [o.label]
        )
      )
    );
  }
  const select = element('select', 'woodfish-effect-select', { 'aria-label': spec.label, ...data });
  for (const o of options) select.append(element('option', '', { value: o.value }, [o.label]));
  return select;
}

export function buildEffectsCard(look: Look, options: EffectsPanelOptions): EffectsCard {
  const expanded = new Set<string>();
  const card = element(
    'div',
    `${look.card} woodfish-effects-card`,
    look.cardStyle ? { style: look.cardStyle } : {}
  );
  const status = element('div', 'woodfish-background-status', { role: 'status' });
  let signature = '';

  const btn = (text: string, attrs: Record<string, string>, extraClass = ''): HTMLElement =>
    element('button', `woodfish-background-button${extraClass}`, { type: 'button', ...attrs }, [
      text,
    ]);

  function effectGroup(effect: EffectStatus): HTMLElement {
    const { id, manifest } = effect;
    const params = Object.entries(manifest.params);
    const left = element('div', look.rowLeft, {}, [
      element('div', look.labelWrap, {}, [
        element('div', look.label, {}, [
          manifest.name,
          element('span', 'woodfish-effect-id', {}, [` ${id}`]),
        ]),
        element('div', look.description, {}, [manifest.description]),
        element('div', 'woodfish-effect-error', { 'data-woodfish-effect-error': id }),
      ]),
    ]);
    const toggle = element(
      'button',
      'woodfish-effect-toggle',
      {
        type: 'button',
        'aria-expanded': 'false',
        'data-woodfish-effect-toggle': id,
        ...(params.length === 0 ? { hidden: '' } : {}),
      },
      ['参数']
    );
    const head = element('div', `${look.row} woodfish-effect-head`, {}, [
      left,
      element('div', `${look.rowRight} woodfish-effect-actions`, {}, [
        toggle,
        switchControl(manifest.name, { 'data-woodfish-effect-switch': id }),
      ]),
    ]);
    const rows = params.map(([key, spec]) =>
      element('div', `${look.row} woodfish-effect-param`, {}, [
        labelBlock(look, spec.label, spec.description),
        element('div', look.rowRight, {}, [
          element(
            'span',
            'woodfish-effect-overridden',
            { 'data-woodfish-effect-overridden': key },
            ['user.css 覆盖']
          ),
          paramControl(id, key, spec),
        ]),
      ])
    );
    const body = element(
      'div',
      'woodfish-effect-body',
      { 'data-woodfish-effect-body': id, hidden: '' },
      [
        ...rows,
        element('div', `${look.row} woodfish-effect-param woodfish-effect-reset-row`, {}, [
          element('div', look.description, {}, [`参数存在 ${id}\\params.json`]),
          btn('恢复默认', { 'data-woodfish-effect-reset': id }),
        ]),
      ]
    );
    return element('div', 'woodfish-effect', { 'data-woodfish-effect': id }, [head, body]);
  }

  function unfold(id: string, open: boolean): void {
    const body = card.querySelector<HTMLElement>(`[data-woodfish-effect-body="${id}"]`);
    const toggle = card.querySelector<HTMLElement>(`[data-woodfish-effect-toggle="${id}"]`);
    if (!body || !toggle) return;
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) expanded.add(id);
    else expanded.delete(id);
  }

  function syncValues(effect: EffectStatus): void {
    const group = card.querySelector<HTMLElement>(`[data-woodfish-effect="${effect.id}"]`);
    if (!group) return;
    group.dataset.state = effect.state;
    group
      .querySelector('[data-woodfish-effect-switch]')
      ?.setAttribute('aria-checked', String(effect.values.enabled));
    const err = group.querySelector<HTMLElement>('[data-woodfish-effect-error]');
    if (err) err.textContent = effect.error ? `加载失败：${effect.error}` : '';
    for (const [key, spec] of Object.entries(effect.manifest.params)) {
      const value = effect.values[key];
      group
        .querySelector(`[data-woodfish-effect-overridden="${key}"]`)
        ?.toggleAttribute('data-on', (effect.overrides ?? []).includes(key));
      const control = group.querySelector<HTMLElement>(`[data-woodfish-effect-param="${key}"]`);
      const output = group.querySelector<HTMLElement>(`[data-woodfish-effect-output="${key}"]`);
      if (!control || (control instanceof HTMLInputElement && control === document.activeElement)) {
        continue;
      }
      if (spec.type === 'boolean') control.setAttribute('aria-checked', String(value === true));
      else if (control instanceof HTMLInputElement) {
        control.value = spec.type === 'color' ? toHex(String(value)) : String(value);
      } else if (control instanceof HTMLSelectElement) control.value = String(value);
      else {
        for (const seg of control.querySelectorAll<HTMLElement>('[data-value]')) {
          seg.setAttribute('aria-checked', String(seg.dataset.value === value));
        }
      }
      if (output) output.textContent = format(spec, value);
    }
  }

  function sync(): void {
    const effects = options.effects();
    const next = effects.map((e) => `${e.id}:${JSON.stringify(e.manifest)}`).join('|');
    if (next !== signature) {
      signature = next;
      const headBtns = [
        ...(options.reload
          ? [
              btn(
                '刷新效果',
                { 'data-woodfish-effects-reload': '' },
                ' woodfish-background-primary'
              ),
            ]
          : []),
        btn('全部恢复默认', { 'data-woodfish-effects-reset-all': '' }),
      ];
      const header = element('div', `${look.row} woodfish-effects-header`, {}, [
        labelBlock(
          look,
          '效果插件',
          `每个效果是一个文件夹（${options.location}），这里改的和 AI 改文件的是同一份参数。改了 effect.js 之后点「刷新效果」或按 Ctrl+Alt+R。`
        ),
        element('div', `${look.rowRight} woodfish-background-buttons`, {}, headBtns),
        status,
      ]);
      const cssRow = element('div', `${look.row} woodfish-effects-user-css`, {}, [
        labelBlock(
          look,
          '自定义 CSS（user.css）',
          `${options.location}\\user.css 最后加载、优先级最高，保存后一两秒生效，升级不会覆盖。写一行 :root { --woodfish-caret-trail-color: #ff4d4f; } 就能换光标拖尾的颜色；所有变量和例子在效果文件夹的 README.md。${options.userCss ? '' : '用户脚本模式下改完要重新运行 woodfish codex install-userscript。'}`
        ),
        element(
          'div',
          `${look.rowRight} woodfish-background-buttons`,
          {},
          options.userCss
            ? [
                btn('打开 user.css', { 'data-woodfish-user-css': 'open' }),
                btn('恢复默认', { 'data-woodfish-user-css': 'reset' }),
              ]
            : []
        ),
      ]);
      card.replaceChildren(header, cssRow, ...effects.map(effectGroup));
      for (const id of expanded) unfold(id, true);
    }
    effects.forEach(syncValues);
  }

  card.addEventListener('input', (event) => {
    const control = event.target instanceof HTMLElement ? event.target : null;
    const key = control?.dataset.woodfishEffectParam;
    const id = control?.dataset.woodfishEffectId;
    const spec =
      id && key ? options.effects().find((e) => e.id === id)?.manifest.params[key] : undefined;
    if (!control || !id || !key || !spec) return;
    const value =
      control instanceof HTMLInputElement
        ? spec.type === 'number'
          ? Number(control.value)
          : control.value
        : control instanceof HTMLSelectElement
          ? control.value
          : undefined;
    const out = control.parentElement?.querySelector<HTMLElement>('[data-woodfish-effect-output]');
    if (out) out.textContent = format(spec, value);
    options.change(id, { [key]: value });
  });
  card.addEventListener('change', (event) => {
    const c = event.target instanceof HTMLSelectElement ? event.target : null;
    if (c?.dataset.woodfishEffectId && c.dataset.woodfishEffectParam) {
      options.change(c.dataset.woodfishEffectId, { [c.dataset.woodfishEffectParam]: c.value });
    }
  });
  card.addEventListener('click', (event) => {
    const t = event.target instanceof Element ? event.target : null;
    if (!t) return;
    const toggle = t.closest<HTMLElement>('[data-woodfish-effect-toggle]');
    if (toggle) {
      const id = toggle.dataset.woodfishEffectToggle ?? '';
      return unfold(id, !expanded.has(id));
    }
    const effectSw = t.closest<HTMLElement>('[data-woodfish-effect-switch]');
    if (effectSw) {
      options.change(effectSw.dataset.woodfishEffectSwitch ?? '', {
        enabled: effectSw.getAttribute('aria-checked') !== 'true',
      });
      return sync();
    }
    const paramSw = t.closest<HTMLElement>('button[role="switch"][data-woodfish-effect-param]');
    if (paramSw) {
      options.change(paramSw.dataset.woodfishEffectId ?? '', {
        [paramSw.dataset.woodfishEffectParam ?? '']:
          paramSw.getAttribute('aria-checked') !== 'true',
      });
      return sync();
    }
    const seg = t.closest<HTMLElement>('[data-value]');
    const grp = seg?.closest<HTMLElement>('[data-woodfish-effect-param]');
    if (seg && grp) {
      options.change(grp.dataset.woodfishEffectId ?? '', {
        [grp.dataset.woodfishEffectParam ?? '']: seg.dataset.value,
      });
      return sync();
    }
    const cssBtn = t.closest<HTMLElement>('[data-woodfish-user-css]');
    if (cssBtn && options.userCss) {
      const open = cssBtn.dataset.woodfishUserCss === 'open';
      if (open ? options.userCss.open() : options.userCss.reset()) {
        status.textContent = open
          ? '已用默认编辑器打开 user.css'
          : 'user.css 已恢复默认（原来的内容留在 user.css.bak）';
      }
      return;
    }
    const reset = t.closest<HTMLElement>('[data-woodfish-effect-reset]');
    if (reset) {
      options.reset(reset.dataset.woodfishEffectReset ?? '');
      return sync();
    }
    if (t.closest('[data-woodfish-effects-reset-all]')) {
      options.reset(null);
      sync();
      status.textContent = '所有效果已恢复默认';
      return;
    }
    if (t.closest('[data-woodfish-effects-reload]') && options.reload) {
      status.textContent = '正在从磁盘重新加载效果……';
      options.reload();
    }
  });

  sync();
  return {
    card,
    sync,
    say: (text: string): void => {
      status.textContent = text;
    },
  };
}
