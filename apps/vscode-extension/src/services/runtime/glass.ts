import { buildNoiseDataUri } from '@woodfish/renderer-runtime';
import { GlassSettings, GlassTargetKey } from '../../types/features';

type GlassTarget = {
  colorVariable: string;
  selectors: string[];
  pseudoSurface?: boolean;
  nativeSelectors?: string[];
  transparentChildren?: string[];
  rounded?: string[];
};

export const NATIVE_GLASS_CLASS = 'modern-ui-frosted-glass';
export const REDUCED_MOTION_CLASS = '.monaco-workbench.monaco-reduce-motion';
export { buildNoiseDataUri };

const WORKBENCH = '.monaco-workbench:not(.hc-black):not(.hc-light)';
const MOTION_CURVE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const REVEAL_SELECTOR = '[data-woodfish-reveal="true"]';
const fmt = (v: number): string => Number(v.toFixed(4)).toString();
const scoped = (selectors: string[], scope = ''): string =>
  selectors.map((s) => `${WORKBENCH}${scope} ${s}`).join(',\n');

export const GLASS_TARGETS: Record<GlassTargetKey, GlassTarget> = {
  menu: {
    colorVariable: '--vscode-menu-background',
    selectors: ['.dropdownMenu', '.contextMenu'],
    nativeSelectors: ['.monaco-menu-container'],
    pseudoSurface: true,
    transparentChildren: ['.monaco-menu-container .monaco-scrollable-element'],
    rounded: ['.monaco-menu-container'],
  },
  hover: {
    colorVariable: '--vscode-editorHoverWidget-background',
    selectors: ['.debug-hover-widget', '.monaco-editor-overlaymessage .message'],
    nativeSelectors: ['.monaco-hover'],
    transparentChildren: ['.monaco-resizable-hover', '.debug-hover-widget .monaco-list-rows'],
    rounded: ['.monaco-hover', '.debug-hover-widget'],
  },
  suggest: {
    colorVariable: '--vscode-editorSuggestWidget-background',
    selectors: ['.monaco-editor .suggest-widget', '.monaco-editor .suggest-details'],
    transparentChildren: [
      '.monaco-editor .suggest-widget .monaco-list-rows',
      '.monaco-editor .suggest-widget .monaco-list',
    ],
    rounded: ['.monaco-editor .suggest-widget', '.monaco-editor .suggest-details'],
  },
  quickInput: {
    colorVariable: '--vscode-quickInput-background',
    selectors: [],
    nativeSelectors: ['.quick-input-widget:not(.quick-input-widget-overlay)'],
    transparentChildren: [
      '.quick-input-widget .monaco-list-rows',
      '.quick-input-widget .quick-input-list .monaco-list',
    ],
    rounded: ['.quick-input-widget'],
  },
  notifications: {
    colorVariable: '--vscode-notifications-background',
    selectors: [],
    nativeSelectors: [
      '.notifications-center',
      '.notifications-toasts .notification-toast.notification-fade-in-done',
    ],
    transparentChildren: [
      '.notifications-list-container',
      '.notifications-center .monaco-list-rows',
    ],
    rounded: ['.notification-toast', '.notifications-center'],
  },
  editorWidget: {
    colorVariable: '--vscode-editorWidget-background',
    selectors: [
      '.monaco-editor .find-widget',
      '.monaco-editor .rename-box',
      '.simple-find-part',
      '.defineKeybindingWidget',
    ],
    nativeSelectors: ['.action-widget'],
    rounded: ['.monaco-editor .find-widget', '.action-widget', '.monaco-editor .rename-box'],
  },
  dropdown: {
    colorVariable: '--vscode-dropdown-background',
    selectors: ['.select-box-dropdown-list-container', '.select-box-details-pane'],
    transparentChildren: ['.select-box-dropdown-list-container .monaco-list-rows'],
  },
  breadcrumbPicker: {
    colorVariable: '--vscode-breadcrumbPicker-background',
    selectors: ['.monaco-breadcrumbs-picker > :not(.arrow)'],
    transparentChildren: ['.monaco-breadcrumbs-picker .monaco-list-rows'],
  },
  debugToolbar: {
    colorVariable: '--vscode-debugToolBar-background',
    selectors: ['.debug-toolbar'],
    rounded: ['.debug-toolbar'],
  },
  stickyScroll: {
    colorVariable: '--vscode-editorStickyScroll-background',
    selectors: ['.monaco-editor .sticky-widget', '.monaco-tree-sticky-container'],
    transparentChildren: ['.monaco-editor .sticky-widget > *', '.monaco-tree-sticky-container > *'],
  },
  paneHeader: {
    colorVariable: '--vscode-sideBarSectionHeader-background',
    selectors: ['.pane-header.expanded'],
  },
  dialog: {
    colorVariable: '--vscode-editorWidget-background',
    selectors: [],
    nativeSelectors: ['.monaco-dialog-box'],
    rounded: ['.monaco-dialog-box'],
  },
};

const ANIMATED_WIDGETS: Array<[string, string, number]> = [
  ['.monaco-menu-container', 'woodfishGlassDrop', 200],
  ['.monaco-hover', 'woodfishGlassFade', 150],
  ['.monaco-editor .suggest-widget', 'woodfishGlassFade', 150],
  ['.monaco-dialog-box', 'woodfishGlassZoom', 250],
  ['.select-box-dropdown-list-container', 'woodfishGlassDrop', 200],
];

const GLASS_BG_PROPS = (colorVar: string): string =>
  [
    `  background-color: var(${colorVar}) !important;`,
    `  background-color: color-mix(in srgb, var(${colorVar}) var(--woodfish-glass-opacity), transparent) !important;`,
    `  background-image: var(--woodfish-glass-noise) !important;`,
    `  -webkit-backdrop-filter: var(--woodfish-glass-filter) !important;`,
    `  backdrop-filter: var(--woodfish-glass-filter) !important;`,
  ].join('\n');

const paintRule = (sel: string, colorVar: string): string =>
  `${sel} {\n${GLASS_BG_PROPS(colorVar)}\n}`;

function paintPseudoSurface(sel: string, colorVar: string): string {
  const pseudo = sel
    .split(',\n')
    .map((s) => `${s}::before`)
    .join(',\n');
  return [
    `${sel} {`,
    '  background-color: transparent !important;',
    '  background-image: none !important;',
    '  -webkit-backdrop-filter: none !important;',
    '  backdrop-filter: none !important;',
    '  isolation: isolate !important;',
    '  overflow: visible !important;',
    '}',
    `${pseudo} {`,
    "  content: '' !important;",
    '  position: absolute !important;',
    '  inset: 0 !important;',
    '  z-index: -1 !important;',
    '  pointer-events: none !important;',
    '  border-radius: inherit !important;',
    GLASS_BG_PROPS(colorVar),
    '}',
  ].join('\n');
}

function buildTargetCss(target: GlassTarget, radius: number): string {
  const parts: string[] = [];
  const paint = target.pseudoSurface ? paintPseudoSurface : paintRule;
  if (target.selectors.length) parts.push(paint(scoped(target.selectors), target.colorVariable));
  const native = target.nativeSelectors ?? [];
  if (native.length) {
    parts.push(paint(scoped(native, `:not(.${NATIVE_GLASS_CLASS})`), target.colorVariable));
    const nativeBefore = native
      .map((s) => `${WORKBENCH}.${NATIVE_GLASS_CLASS} ${s}::before`)
      .join(',\n');
    parts.push(
      [
        `${nativeBefore} {`,
        '  background-image: var(--woodfish-glass-noise) !important;',
        '  -webkit-backdrop-filter: var(--woodfish-glass-filter) !important;',
        '  backdrop-filter: var(--woodfish-glass-filter) !important;',
        '}',
      ].join('\n')
    );
  }
  if (target.transparentChildren?.length) {
    parts.push(
      `${scoped(target.transparentChildren)} {\n  background-color: transparent !important;\n}`
    );
  }
  if (radius > 0 && target.rounded?.length) {
    parts.push(`${scoped(target.rounded)} {\n  border-radius: ${fmt(radius)}px !important;\n}`);
  }
  return parts.join('\n\n');
}

const ANIMATION_CSS = [
  [
    '@keyframes woodfishGlassDrop {',
    '  from { opacity: 0; transform: translateY(-6px) scale(0.985); }',
    '  to { opacity: 1; transform: none; }',
    '}',
    '@keyframes woodfishGlassFade { from { opacity: 0; } to { opacity: 1; } }',
    '@keyframes woodfishGlassZoom {',
    '  from { opacity: 0; transform: scale(0.97); }',
    '  to { opacity: 1; transform: none; }',
    '}',
    '@keyframes woodfishGlassDim { from { background-color: transparent; } }',
  ].join('\n'),
  ...ANIMATED_WIDGETS.map(
    ([sel, kf, ms]) => `${sel} {\n  animation: ${kf} ${ms}ms ${MOTION_CURVE} backwards;\n}`
  ),
  '.monaco-workbench .dimmed {\n  animation: woodfishGlassDim 200ms linear backwards;\n}',
  `${[...ANIMATED_WIDGETS.map(([s]) => s), '.monaco-workbench .dimmed']
    .map((s) => `${REDUCED_MOTION_CLASS} ${s.replace(/^\.monaco-workbench /, '')}`)
    .join(
      ',\n'
    )} {\n  animation: none !important;\n}\n@media (prefers-reduced-motion: reduce) {\n  ${[
    ...ANIMATED_WIDGETS.map(([s]) => s),
    '.monaco-workbench .dimmed',
  ].join(',\n  ')} {\n    animation: none !important;\n  }\n}`,
].join('\n\n');

const REVEAL_CSS = [
  `${REVEAL_SELECTOR} {`,
  '  background-image: radial-gradient(',
  '    circle var(--woodfish-reveal-size) at var(--woodfish-reveal-x, 50%) var(--woodfish-reveal-y, 50%),',
  '    var(--woodfish-reveal-color),',
  '    transparent 100%',
  '  ) !important;',
  '}',
  `${REDUCED_MOTION_CLASS} ${REVEAL_SELECTOR} {`,
  '  background-image: none !important;',
  '}',
  '@media (prefers-reduced-motion: reduce) {',
  `  ${REVEAL_SELECTOR} {`,
  '    background-image: none !important;',
  '  }',
  '}',
].join('\n');

export function buildGlassCss(settings: GlassSettings): string {
  if (!settings.enabled) return '';
  const filter =
    settings.mode === 'acrylic'
      ? `url(#woodfish-acrylic) saturate(${fmt(settings.saturate)}%)`
      : `blur(${fmt(settings.blur)}px) saturate(${fmt(settings.saturate)}%)`;
  const vars = [
    ':root {',
    `  --woodfish-glass-filter: ${filter};`,
    `  --woodfish-glass-blur: ${fmt(settings.blur)};`,
    `  --woodfish-glass-opacity: ${fmt(settings.opacity * 100)}%;`,
    `  --woodfish-glass-noise: ${settings.noise > 0 ? buildNoiseDataUri(settings.noise) : 'none'};`,
    `  --woodfish-glass-mode: ${settings.mode};`,
    `  --woodfish-reveal-enabled: ${settings.reveal ? 1 : 0};`,
    '  --woodfish-reveal-color: rgb(255 255 255 / 9%);',
    '  --woodfish-reveal-size: 120px;',
    '}',
    '.monaco-workbench.vs {',
    '  --woodfish-reveal-color: rgb(0 0 0 / 6%);',
    '}',
  ].join('\n');
  const surfaces = [
    `${WORKBENCH}.${NATIVE_GLASS_CLASS} {\n  --modern-ui-glass-opacity: var(--woodfish-glass-opacity) !important;\n}`,
    ...settings.targets.map((k) => buildTargetCss(GLASS_TARGETS[k], settings.borderRadius)),
  ].join('\n\n');
  const parts = [
    vars,
    `@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)) {\n@media not (prefers-reduced-transparency: reduce) {\n${surfaces}\n}\n}`,
  ];
  if (settings.animations) parts.push(ANIMATION_CSS);
  if (settings.reveal) parts.push(REVEAL_CSS);
  return parts.join('\n\n');
}

export type NativePart = {
  selectors: string[];
  colorVariable: string;
  kind: 'main' | 'panel' | 'strip';
  frostedPseudo?: '::before' | '::after' | ':not(.drop-target-right)::before';
  relativeContainer?: boolean;
};

export const NATIVE_PARTS: NativePart[] = [
  {
    kind: 'main',
    colorVariable: '--vscode-editor-background',
    selectors: [
      '.monaco-workbench .part.editor > .content',
      '.monaco-workbench .editor-group-container',
      '.monaco-editor',
      '.monaco-editor-background',
      '.monaco-editor .margin',
      '.monaco-workbench .part.editor > .content .editor-group-container > .editor-container',
    ],
  },
  {
    kind: 'strip',
    colorVariable: '--vscode-editorGroupHeader-tabsBackground',
    selectors: [
      '.monaco-workbench .part.editor > .content .editor-group-container > .title',
      '.monaco-workbench .part.editor > .content .editor-group-container > .title .tabs-and-actions-container',
    ],
  },
  {
    kind: 'strip',
    colorVariable: '--vscode-tab-inactiveBackground',
    selectors: ['.monaco-workbench .tabs-container > .tab:not(.active)'],
    frostedPseudo: ':not(.drop-target-right)::before',
    relativeContainer: false,
  },
  {
    kind: 'strip',
    colorVariable: '--vscode-tab-activeBackground',
    selectors: ['.monaco-workbench .tabs-container > .tab.active'],
    frostedPseudo: ':not(.drop-target-right)::before',
    relativeContainer: false,
  },
  {
    kind: 'panel',
    colorVariable: '--vscode-sideBar-background',
    selectors: ['.monaco-workbench .part.sidebar', '.monaco-workbench .part.auxiliarybar'],
  },
  {
    kind: 'strip',
    colorVariable: '--vscode-activityBar-background',
    selectors: ['.monaco-workbench .part.activitybar'],
    // Preserve VS Code's `.activitybar.bordered:before` border rule.
    frostedPseudo: '::after',
  },
  {
    kind: 'panel',
    colorVariable: '--vscode-panel-background',
    selectors: ['.monaco-workbench .part.panel'],
  },
  {
    kind: 'strip',
    colorVariable: '--vscode-statusBar-background',
    selectors: ['.monaco-workbench .part.statusbar'],
  },
  {
    kind: 'strip',
    colorVariable: '--vscode-titleBar-activeBackground',
    selectors: ['.monaco-workbench .part.titlebar'],
  },
];

export const isNativeWindowActive = (
  settings: GlassSettings,
  platform: typeof process.platform = process.platform
): boolean =>
  settings.enabled &&
  settings.nativeWindow.enabled &&
  (platform === 'darwin' || platform === 'win32');

export function buildNativeWindowCss(
  settings: GlassSettings,
  platform: typeof process.platform = process.platform
): string {
  if (!isNativeWindowActive(settings, platform)) return '';
  const opacity = `${fmt(settings.nativeWindow.opacity * 100)}%`;
  const parts = [
    'html,\nbody,\n.monaco-workbench {\n  background: transparent !important;\n}',
    ...NATIVE_PARTS.map(
      (p) =>
        `${p.selectors.join(',\n')} {\n  background-color: color-mix(in srgb, var(${p.colorVariable}) ${opacity}, transparent) !important;\n}`
    ),
    `.monaco-editor .minimap canvas:not(.minimap-decorations-layer) {\n  opacity: ${fmt(Math.max(0.4, settings.nativeWindow.opacity))};\n}`,
  ];
  return `@media not (prefers-reduced-transparency: reduce) {\n${parts.join('\n\n')}\n}`;
}
