export interface SelectorGroup {
  readonly selectors: readonly string[];
  readonly alwaysPresent: boolean;
  readonly description: string;
}

const g = (
  selectors: string | readonly string[],
  description: string,
  alwaysPresent = false
): SelectorGroup => ({
  selectors: typeof selectors === 'string' ? [selectors] : selectors,
  alwaysPresent,
  description,
});

const COMPOSER_ROOT = '[data-codex-composer-root]';
const NEW_CHAT = '[data-composer-utility-bar-variant="home"]';
const DOT_ROOT = '.messaging-root.messaging-embedded';
const DOT_USER_ROW = `${DOT_ROOT} .message-row.self:not(.assistant)`;
const DOT_INLINE_CODE_NODE =
  ':is([class^="InlineCode-"][data-markdown-copy], [class*=" InlineCode-"][data-markdown-copy], [data-markdown-copy="inline-code"])';
const ASSISTANT_MARKDOWN = `[data-markdown-text-style="assistant-message"]:not(${DOT_USER_ROW} *)`;
const composerSurfaceOf = (variant: string): readonly string[] => [
  `${COMPOSER_ROOT} ${variant}:not(${NEW_CHAT})`,
  `${COMPOSER_ROOT} ${variant}${NEW_CHAT} [data-composer-body]`,
];

const floatingSurfaces = [
  '[popover] > [data-anchor-positioning="native"]',
  '[popover][data-anchor-positioning="native"]',
  '[data-radix-popper-content-wrapper] > *',
  'div[role="tooltip"][id]',
  '[data-slot="popover-content"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '[data-sonner-toast]',
  '[data-composer-overlay-floating-ui="true"] > *',
].join(', ');

export const CODEX_SELECTORS = {
  appShell: g('[data-app-shell-main-surface]', '主界面', true),
  backgroundSurface: g(
    [
      '[data-app-shell-surface-backing]',
      '.messaging-root.messaging-embedded',
      '.messaging-root.messaging-embedded .thread-pane',
    ],
    '聊天壳层底板'
  ),
  page: g('[data-codex-history-swipe-page] > .electron\\:bg-surface', '设置等页面'),
  sidebar: g('[data-sidebar-navigation-root]', '侧栏'),
  sidebarThreadRow: g('[data-app-action-sidebar-thread-row]', '侧栏会话'),
  sidebarActiveThread: g('[data-app-action-sidebar-thread-active="true"]', '当前会话'),
  sidebarRunningThread: g(
    '[data-app-action-sidebar-thread-row]:has(.motion-safe\\:animate-spin)',
    '运行中的会话'
  ),
  composer: g(COMPOSER_ROOT, '输入框'),
  composerSurface: g(
    [
      `${COMPOSER_ROOT} [data-composer-surface-variant]:not(${NEW_CHAT})`,
      `${COMPOSER_ROOT} ${NEW_CHAT} [data-composer-body]`,
    ],
    '输入框外框（Codex 画背景和圆角的那一层）'
  ),
  circularControls: g(
    [
      '.rounded-full',
      '[role="switch"]',
      '[role="radio"]',
      '[data-slot="avatar"]',
      '[data-slot="badge"]',
      '[data-slot="switch-thumb"]',
      '[data-avatar]',
      `${COMPOSER_ROOT} ${NEW_CHAT} [data-composer-body][data-composer-layout="single-line"]`,
      'input[type="radio"]',
    ],
    '保留圆弧的头像、徽标、开关和胶囊'
  ),
  roundedComposer: g(
    [
      `${COMPOSER_ROOT} [data-composer-surface-variant]:not(${NEW_CHAT}):is([data-composer-layout="multiline"], [data-composer-radius-variant="compact"], [data-composer-radius-variant="large"])`,
      `${COMPOSER_ROOT} ${NEW_CHAT} [data-composer-body][data-composer-layout="multiline"]`,
    ],
    '非胶囊形的输入框表面'
  ),
  composerEditor: g(`${COMPOSER_ROOT} [contenteditable="true"]`, '输入框编辑区'),
  composerPrimaryButton: g(`${COMPOSER_ROOT} .bg-composer-primary`, '发送按钮'),
  timeline: g('[data-app-action-timeline-scroll]', '对话内容'),
  userMessage: g('[data-user-message-bubble]', '用户消息'),
  assistantMarkdown: g(ASSISTANT_MARKDOWN, '助手回复'),
  dotUserBubble: g(
    `${DOT_USER_ROW} .message-bubble:not(:has([data-orbit-message-parts]))`,
    'Dot 用户消息气泡'
  ),
  dotInlineCode: g(`${DOT_ROOT} .message-text ${DOT_INLINE_CODE_NODE}`, 'Dot 内联代码'),
  dotAssistantInlineCode: g(
    `[data-woodfish-codex] ${DOT_ROOT} .message-row:is(.assistant, :not(.self)) .message-text ${DOT_INLINE_CODE_NODE}`,
    'Dot 助手内联代码'
  ),
  codeBlockSource: g('[data-code-block-source="true"]', '代码块'),
  codeToken: g('[data-code-block-source="true"] code span', '代码 token'),
  diff: g('diffs-container', 'diff 视图'),
  activeTab: g('[data-app-shell-tab-controller] [role="tab"][aria-selected="true"]', '当前标签页'),
  revealTarget: g(
    [
      '[data-app-action-sidebar-thread-row]',
      '[data-app-action-sidebar-project-row]',
      'nav[data-app-navigation-rail] button',
      '[role="menuitem"]',
      '[role="option"]',
      '[role="tab"]',
    ],
    '跟随指针柔光的列表项与按钮'
  ),
  composerMenuHeader: g(
    '[data-composer-overlay-floating-ui="true"] [data-mention-section-id] > :not([data-mention-section-items])',
    '输入框菜单分组标题'
  ),
  mainTopFade: g('[data-app-shell-main-content-top-fade] > [aria-hidden="true"]', '主区顶部渐隐'),
  threadFooter: g(
    '[data-thread-scroll-footer] > .bg-surface.pointer-events-none',
    '输入框后方的底条'
  ),
  threadFooterBackdrop: g(':not(body):has(> [data-thread-scroll-footer])', '输入框后方的底板容器'),
  composerLayout: g(
    [
      `${COMPOSER_ROOT} [data-composer-surface-variant="default"]`,
      `${COMPOSER_ROOT} [data-composer-surface-variant="opaque"]`,
    ],
    '输入框底板（Codex 的颜色变量所在的层）'
  ),
  composerFill: g(
    [
      ...composerSurfaceOf('[data-composer-surface-variant="default"]'),
      ...composerSurfaceOf('[data-composer-surface-variant="opaque"]'),
    ],
    '输入框底板上的窗口背景'
  ),
  floatingLayer: g(
    `:is(${floatingSurfaces}):not([popover]:has(> [data-anchor-positioning="native"]), [data-radix-popper-content-wrapper], [data-composer-overlay-floating-ui="true"])`,
    '菜单与浮层'
  ),
} as const satisfies Record<string, SelectorGroup>;

export type CodexSelectorGroup = keyof typeof CODEX_SELECTORS;

export const selectorOf = (group: CodexSelectorGroup): string =>
  CODEX_SELECTORS[group].selectors.join(', ');

export const CODE_TOKEN_SELECTOR = selectorOf('codeToken');
export const CODE_ROOT_SELECTOR = selectorOf('codeBlockSource');
export const BODY_TEXT_SELECTOR = 'p li h1 h2 h3 h4 h5 h6 blockquote td th'
  .split(' ')
  .map((tag) => `${ASSISTANT_MARKDOWN} ${tag}`)
  .join(', ');
export const BODY_ROOT_SELECTOR = selectorOf('assistantMarkdown');
export const DOT_ROOT_SELECTOR = DOT_ROOT;
