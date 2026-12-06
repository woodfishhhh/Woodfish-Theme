import {
  ClipRect,
  Disposer,
  EffectHostApi,
  EffectTheme,
  SHARED_EFFECT_LIB,
  cutArea,
  resolveHostEffectTheme,
  startEffectHost,
  trackHostStreaming,
  watchEditableTyping,
} from '@woodfish/renderer-runtime';
import { EffectValues } from '@woodfish/theme-core';
import {
  BODY_TEXT_SELECTOR,
  CODEX_SELECTORS,
  CodexSelectorGroup,
  DOT_ROOT_SELECTOR,
} from '../selectors';
import { CodexSettings, findCodexPalette } from '../settings';

const joined = (group: CodexSelectorGroup): string => CODEX_SELECTORS[group].selectors.join(', ');

export const CODEX_EFFECT_SELECTORS: Readonly<Record<string, string>> = Object.freeze({
  composer: joined('composer'),
  composerSurface: joined('composerSurface'),
  composerEditor: joined('composerEditor'),
  composerPrimaryButton: joined('composerPrimaryButton'),
  composerMenuHeader: joined('composerMenuHeader'),
  editorRoot: joined('composer'),
  threadRow: joined('sidebarThreadRow'),
  activeThread: joined('sidebarActiveThread'),
  runningThread: joined('sidebarRunningThread'),
  assistantMarkdown: joined('assistantMarkdown'),
  userMessage: joined('userMessage'),
  bodyText: BODY_TEXT_SELECTOR,
  dotRoot: DOT_ROOT_SELECTOR,
  dotInlineCode: joined('dotAssistantInlineCode'),
  activeTab: joined('activeTab'),
  floatingLayer: joined('floatingLayer'),
  revealTarget: joined('revealTarget'),
  timeline: joined('timeline'),
});

export const CODEX_EFFECT_LIB = SHARED_EFFECT_LIB;

export function codexEffectTheme(settings: CodexSettings): EffectTheme {
  const root = document.documentElement;
  const mode = root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const slug = settings.palette[mode];
  return resolveHostEffectTheme({
    mode,
    palette: slug ? findCodexPalette(slug) : null,
    styleRoot: root,
    accentVar: '--app-color-text-accent',
    accentFallback: '#339cff',
    bgVar: '--app-color-background-surface',
    darkBgFallback: '#181818',
  });
}

export function findStreamingReply(): Element | null {
  const running = `${CODEX_SELECTORS.sidebarRunningThread.selectors[0]}${CODEX_SELECTORS.sidebarActiveThread.selectors[0]}`;
  if (!document.querySelector(running)) return null;
  const thread = [...document.querySelectorAll(joined('timeline'))].find(
    (t) => t.getClientRects().length > 0
  );
  if (!thread) return null;
  const replies = thread.querySelectorAll(joined('assistantMarkdown'));
  const users = thread.querySelectorAll(joined('userMessage'));
  const reply = replies[replies.length - 1] ?? null;
  const user = users[users.length - 1] ?? null;
  return reply &&
    (!user || (user.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
    ? reply
    : null;
}

function coverByComposer(reply: Element): (area: ClipRect) => ClipRect {
  const find = (): Element | null =>
    reply.closest(joined('timeline'))?.querySelector(joined('threadFooter')) ?? null;
  let strip = find();
  return (area) => {
    if (strip && !strip.isConnected) strip = find();
    return strip ? cutArea(area, { ...area, bottom: strip.getBoundingClientRect().top }) : area;
  };
}

export function trackStreaming(host: EffectHostApi): Disposer {
  return trackHostStreaming(host, {
    findReply: findStreamingReply,
    cover: coverByComposer,
    attributeFilter: ['data-app-action-sidebar-thread-active'],
  });
}

export interface CodexEffectsOptions {
  settings: () => CodexSettings;
  nodeAttributes: Readonly<Record<string, string>>;
  idPrefix: string;
  core: (name: string, values: EffectValues | null) => void;
  onError: (id: string, message: string) => void;
}

export interface CodexEffects {
  host: EffectHostApi;
  dispose: Disposer;
}

export function startCodexEffects(options: CodexEffectsOptions): CodexEffects {
  const host = startEffectHost({
    host: 'codex',
    theme: () => codexEffectTheme(options.settings()),
    selectors: CODEX_EFFECT_SELECTORS,
    lib: CODEX_EFFECT_LIB,
    idPrefix: options.idPrefix,
    nodeAttributes: options.nodeAttributes,
    reducedMotion: () => document.documentElement.getAttribute('data-reduced-motion') === 'true',
    core: options.core,
    onError: options.onError,
    log: (id, message) => console.warn(`[Woodfish] 效果 ${id}：${message}`),
  });
  const typing = watchEditableTyping(CODEX_EFFECT_SELECTORS.composerEditor, host);
  const streaming = trackStreaming(host);
  const themeObserver = new MutationObserver(() => host.themeChanged());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'class'],
  });
  return {
    host,
    dispose(): void {
      themeObserver.disconnect();
      typing();
      streaming();
      host.dispose();
    },
  };
}
