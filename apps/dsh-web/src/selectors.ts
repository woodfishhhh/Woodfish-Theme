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

const SESSION_ROW = '[role="tree"] [role="treeitem"][data-row-key^="session:"]';
const ASSISTANT_STEP = '[data-chat-flow-kind="assistant-step"]';

export const DSH_SELECTORS = {
  page: g('html[data-ds-theme-source]', 'dsh 页面', true),
  appRoot: g('[data-slot="root"]', '主界面', true),
  frame: g('[data-slot="root"] > *', '窗口框架', true),
  sidebar: g('[data-slot="sidebar"] > *', '侧栏'),
  sidebarColumn: g(':has(> [data-slot="sidebar"])', '侧栏所在的列'),
  sessionRow: g(SESSION_ROW, '会话行'),
  activeSession: g(`${SESSION_ROW}[aria-selected="true"]`, '当前会话'),
  runningSession: g(`${SESSION_ROW}:has([data-state="ongoing"])`, '运行中的会话'),
  activeTab: g(
    [
      '[data-conversation-tabs] [role="tab"][aria-selected="true"]',
      '[data-dockkit-strip] [role="tab"][aria-selected="true"]',
    ],
    '当前标签'
  ),
  timeline: g('[data-chat-flow]', '对话流'),
  composerSeat: g('[data-composer-seat]', '输入框底栏'),
  composer: g('[data-composer-card]', '输入框'),
  composerEditor: g('[data-composer-input]', '输入框编辑区'),
  composerSendButton: g('[data-composer-card] button[aria-busy]:not([aria-haspopup])', '发送按钮'),
  assistantStep: g(ASSISTANT_STEP, '助手回复'),
  streamingReply: g(`${ASSISTANT_STEP} [data-streaming="true"]`, '正在输出的回复'),
  userMessage: g('[data-chat-flow-kind="user"] [data-message-bubble]', '用户消息'),
  codeBlock: g('[data-code-block-content]', '代码块'),
  codeToken: g(
    ['[data-code-block-content] pre.shiki .line > span', '[data-diff-code] > span'],
    '代码与 Diff token'
  ),
  toolDiff: g(['[data-diff]', '[data-diff-code]'], 'Diff 视图'),
  codePreview: g('[data-code-preview]', '侧栏代码预览'),
  floatingLayer: g(
    ['[data-menu-material]', '[role="menu"]', '[role="listbox"]', '[role="dialog"]'],
    '浮层'
  ),
  settingsModal: g('[data-shortcut-modal="settings"]', '设置弹窗'),
  menuItem: g(
    [
      '[role="menu"] [role="menuitem"]',
      '[role="menu"] [role="menuitemradio"]',
      '[role="menu"] [role="menuitemcheckbox"]',
      '[role="listbox"] [role="option"]',
    ],
    '菜单项'
  ),
} as const satisfies Record<string, SelectorGroup>;

export type DshSelectorGroup = keyof typeof DSH_SELECTORS;

export const selectorOf = (group: DshSelectorGroup): string =>
  DSH_SELECTORS[group].selectors.join(', ');

export const CODE_TOKEN_SELECTOR = selectorOf('codeToken');
export const CODE_ROOT_SELECTOR = [
  ...DSH_SELECTORS.codeBlock.selectors,
  ...DSH_SELECTORS.toolDiff.selectors,
].join(', ');
export const BODY_TEXT_SELECTOR = 'p li h1 h2 h3 h4 h5 h6 blockquote td th'
  .split(' ')
  .map((tag) => `${ASSISTANT_STEP} ${tag}`)
  .join(', ');

export const DARK_BODY = 'body[data-ds-dark-theme]';
export const LIGHT_BODY = 'body:not([data-ds-dark-theme])';

export const modeScope = (mode: 'dark' | 'light'): string =>
  `:root:root ${mode === 'dark' ? DARK_BODY : LIGHT_BODY}`;
