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
import { BODY_TEXT_SELECTOR, selectorOf } from '../selectors';
import { DshSettings, findDshPalette } from '../settings';

const single = (selector: string): string =>
  selector.includes(',') ? `:is(${selector})` : selector;

export const DSH_EFFECT_SELECTORS: Readonly<Record<string, string>> = Object.freeze({
  composer: single(selectorOf('composer')),
  composerSurface: single(selectorOf('composer')),
  composerEditor: single(selectorOf('composerEditor')),
  composerPrimaryButton: single(selectorOf('composerSendButton')),
  editorRoot: single(selectorOf('composer')),
  threadRow: single(selectorOf('sessionRow')),
  activeThread: single(selectorOf('activeSession')),
  runningThread: single(selectorOf('runningSession')),
  assistantMarkdown: single(selectorOf('assistantStep')),
  userMessage: single(selectorOf('userMessage')),
  bodyText: single(BODY_TEXT_SELECTOR),
  activeTab: single(selectorOf('activeTab')),
  floatingLayer: single(selectorOf('floatingLayer')),
  revealTarget: single(selectorOf('menuItem')),
  timeline: single(selectorOf('timeline')),
});

export const DSH_EFFECT_LIB = SHARED_EFFECT_LIB;

export function dshEffectTheme(settings: DshSettings): EffectTheme {
  const mode = document.body?.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light';
  const slug = settings.palette[mode];
  return resolveHostEffectTheme({
    mode,
    palette: slug ? (findDshPalette(slug) ?? null) : null,
    styleRoot: document.body ?? document.documentElement,
    accentVar: '--dsw-alias-state-business-primary',
    accentFallback: '#4176e6',
    bgVar: '--dsw-alias-bg-base',
    darkBgFallback: '#151517',
    fgVar: '--dsw-alias-label-primary',
  });
}

export function findStreamingReply(): Element | null {
  const marked = [...document.querySelectorAll(selectorOf('streamingReply'))].filter(
    (el) => el.getClientRects().length > 0
  );
  return marked[marked.length - 1] ?? null;
}

function coverByComposer(reply: Element): (area: ClipRect) => ClipRect {
  const find = (): Element | null =>
    reply.closest('[data-conversation-scroll]')?.querySelector(selectorOf('composer')) ?? null;
  let composer = find();
  return (area) => {
    if (!composer?.isConnected) composer = find();
    return composer
      ? cutArea(area, { ...area, bottom: composer.getBoundingClientRect().top })
      : area;
  };
}

export function trackStreaming(host: EffectHostApi): Disposer {
  return trackHostStreaming(host, {
    findReply: findStreamingReply,
    cover: coverByComposer,
    attributeFilter: ['data-streaming', 'aria-selected'],
  });
}

export interface DshEffectsOptions {
  settings: () => DshSettings;
  idPrefix: string;
  core: (name: string, values: EffectValues | null) => void;
  onError: (id: string, message: string) => void;
}

export interface DshEffects {
  host: EffectHostApi;
  dispose: Disposer;
}

export function startDshEffects(options: DshEffectsOptions): DshEffects {
  const host = startEffectHost({
    host: 'dsh',
    theme: () => dshEffectTheme(options.settings()),
    selectors: DSH_EFFECT_SELECTORS,
    lib: DSH_EFFECT_LIB,
    idPrefix: options.idPrefix,
    core: options.core,
    onError: options.onError,
    log: (id, message) => console.warn(`[Woodfish] 效果 ${id}：${message}`),
  });
  const typing = watchEditableTyping(DSH_EFFECT_SELECTORS.composerEditor, host);
  const streaming = trackStreaming(host);
  const themeObserver = new MutationObserver(() => host.themeChanged());
  if (document.body) {
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-ds-dark-theme'],
    });
  }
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
